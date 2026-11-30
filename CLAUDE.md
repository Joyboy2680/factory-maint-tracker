# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.
**ไฟล์นี้ถูกโหลดทุกเทิร์น — เก็บแค่แผนที่ + กฎที่พลาดแล้วพัง** รายละเอียด/เหตุผล/ประวัติอยู่ใน `docs/` (ตารางท้ายไฟล์)
ตัดจาก 508 บรรทัดเมื่อ 5 ต.ค. 2026 โดยย้ายเนื้อหาเดิมไป [docs/architecture.md](docs/architecture.md) กับ
[docs/zones-machines.md](docs/zones-machines.md) แบบคำต่อคำ — ของเดิมทั้งไฟล์: `_bak/CLAUDE.md/CLAUDE.md.bak_preslim`

## What this is

โรงงานภายใน web app (Thai-language UI) for tracking machine maintenance/production on the shop
floor: daily checklists, monthly PM, spare-part inventory, shift-change handover, revision log, OEE,
Line Stop, Setup requisition, fixture checks. **No longer reads the V7 program's database for OEE/Line Stop** (14 Oct 2026 — Traceability
removed; machine logs are read by the web itself, `machine_logs.js` / `auto1_logs.js`) — the one exception is the read-only
Q&A orb `ask_v7.js` (23 Oct 2026, ordered by the shop floor). Runs on a LAN; everyone sees the same data update in realtime (SSE).

Git since 14 Oct 2026, **code only** (whitelist `.gitignore` — data, forms, QR labels and secrets never go in;
[docs/git-update.md](docs/git-update.md)). No build step, no test suite, no bundler. One Node.js process serving plain HTML/CSS/JS from
`public/` plus a JSON REST + SSE API. **Production system the factory depends on daily** — verify by
running the server and exercising the page/route (see the `run` skill); there are no lint/test scripts.

## Where things are

| อยู่ที่ | คืออะไร |
| --- | --- |
| `server.js` | monolith (~10k บรรทัด): config, `MACHINES`, storage, auth, SSE, route ส่วนใหญ่ — แบ่งด้วย `// ===== Feature =====` |
| `*.js` ที่ราก | โมดูลที่ server.js `require()` แล้วส่ง `app`/deps ให้: `line_stop` `fixture` `setup_req` `spare` `machine_logs` (log เครื่อง A2/EOL/COMMU — worker) `oee_board` `pm_book` `report` `secrets` `xls_form` `xls_images` `auto1_logs` `audit` (ประวัติ "ใครทำอะไร" — middleware จดทุก POST/PUT/DELETE ลง db/audit.db) `probe_form` (ใบ Probe pin F-EN-004 ต่อท้ายใบ Daily) `iot` (บอร์ด ESP32 อ่านไฟทาวเวอร์ → `/iot` · db/iot.db) `locker` (ตู้อะไหล่ล็อกไฟฟ้า 32 ตู้ — **ปิดไว้** · ต้อง require ก่อน spare) `monitor` (ผังไลน์สด `/monitor`) `serial_data` (นับชิ้น + ช่วงหยุด EOL/COMMU/AUTOMATION 2 จาก Serial_data บนไดรฟ์กลาง ให้ Monitor + OEE + Line Stop — อ่านอย่างเดียว) `rowstore` (ใบ PM/Setup/Fixture/ประวัติอะไหล่ แถวละใบ — 16 พ.ย. 2026 ดู docs/scale.md) `img_shrink` (ย่อรูปอัปโหลดใน worker) `robot` (รถหุ่นยนต์ส่งของ `/robot` · db/robot.json) `hub_board` (หน้ารวมทุกพื้นที่ `/hub` — อ่านอย่างเดียว) |
| `xls_*.ps1` / `xls_fill_worker.py` | ตัวเติม/ตรวจฟอร์ม `.xls` ผ่าน Excel COM (LibreOffice เป็นทางสำรอง) |
| `public/` | **หน้าเว็บทั้งหมด** — HTML/CSS/JS หนึ่งชุดต่อหน้า · มี [public/CLAUDE.md](public/CLAUDE.md) ของตัวเอง |
| `zones/` | ข้อมูลเครื่อง/ใบเช็คที่สกัดจากใบจริงของแต่ละพื้นที่ (`zones/ALLMACHINE/*.json` ฯลฯ) |
| `db/` | `data.db` (SQLite, WAL) + `backup/` · `config.local.json` = กุญแจถอดรหัส **ต้องไปด้วยกันเสมอ** |
| `templates*/` `Check sheet/` `Production/` `Name_List/` | ฟอร์มโรงงาน · ใบต้นฉบับ · ไฟล์ของ Production · ทะเบียนชื่อพนักงาน |
| `ALL_QR/` `uploads/` `*_images/` | ป้าย QR (ระบบทำเอง) · รูปคู่มือ · รูปที่ช่างถ่าย |
| `_bak/` | ไฟล์สำรองก่อนแก้ใหญ่ — **ไม่ใช่ขยะ ห้ามล้าง** |
| `<โฟลเดอร์>/CLAUDE.md` | หน้าที่ของโฟลเดอร์นั้น (4 พ.ย. 2026) · ยกเว้น `.git` `node_modules` `_bak` junction และโฟลเดอร์ย่อยของ `.claude` `graphify-out` `db/backup` · โฟลเดอร์ใหม่ต้องเขียนเพิ่ม |

## Running it

```
node server.js              # or start.bat — http://localhost:3000
```
Live server = `watchdog.ps1` (hidden, auto-restarts node) — restart = stop the watchdog first, then node, then start
the watchdog again ([docs/auto-restart.md](docs/auto-restart.md)). Node 22+ (`node:sqlite`); `better-sqlite3` is only
the fallback. Default logins and why they can't stay default: [docs/architecture.md](docs/architecture.md).
The web never opens V7's `traceability.db` except `ask_v7_worker.js` (read-only, in a worker, Q&A only — 23 Oct 2026) — don't add
any other reader; V7 is a separate program for NG classification (14 Oct 2026). Never write that DB.

## กฎที่พลาดแล้วพัง (อ่านเหตุผลเต็มใน docs/architecture.md)

**Storage** — SQLite is a JSON blob store, all filtering in JS on the in-memory `store`.
- New top-level `store.*` field → add it to `kvpairs` in `save()` **and** to `load()`, or it silently never persists.
- Writing a kv row directly → also `_savedKv.set(k, json)`. `save(id)` for changed records; `saveSessions()` only when nothing but sessions changed.
- WAL mode: **never copy `data.db` alone** as a backup (use "สำรองตอนนี้" or stop the server). Stop the server before editing the DB.
- Passcodes / QR tokens / SMTP password are encrypted at rest with `secretKey` in `config.local.json`.
  Scripts reading those kv rows directly must `secrets.openMap()` them. Never print/log passcodes or QR links — a link is a key.

**Records API**
- `GET /api/records` with no params = current month only; always pass a date range. Frontend: `await loadRecords()` before rendering a changed month.
- `PUT /api/records/:id` must never write `machine`/`date` straight from the body (`undefined` = record vanishes forever).
- Edits carry `baseUpdatedAt` → 409 on conflict; duplicate machine+date → 409 unless `allowDup:1`; unknown machine code → reject (`machineKnown()` — `zoneOfMachine()` answers `DEFAULT_ZONE` for typos).
- The 4-arg error handler stays after every route — don't add routes below it.

**Auth & zones**
- Roles `guest < member < leader < admin`; Supervisor = leader + `supervisor:true`. Admin sessions never expire.
- **Read anywhere, write only in your zone**: every write route checks `canEditZone` / `canApproveZone` server-side; `zoneReadOnly()` in the UI is only a mirror. Leaders are zone-bound too.
- Every settings/admin route needs a server-side admin guard. Approver/signature fields use `signName(u)`, never `u.username`.
- Every write is logged by `audit.js` automatically — a new route needs no code, only a Thai label in its `RULES`. Keep secrets out: body keys matching `SECRET_KEY` are masked, whole-secret routes are `noBody`, and only `error` is ever read from a response ([docs/architecture.md](docs/architecture.md)).
- Accounts are employee numbers; names come from `Name_List/*.xlsx` (first name only). No self-service password reset by design.
- **Visitors / not logged in = read-only everywhere (24 Nov 2026)**: one gate in server.js (after audit middleware) blocks every POST/PUT/PATCH/DELETE under `/api/` unless `realWriter(u)` (not guest · Production must be approved) → 401 `needLogin`. Line Stop and ใบขอ Setup now need a login too — **except SIS Production steps** (report a stop / request · confirm · end · cancel Setup) **and AUTOMATION Line Stop save/edit (26 Nov — delete still needs login)**, opened by `openNoLogin()` (`noLogin` line in line_stop.js · `NOLOGIN_ZONES` in setup_req.js). A route that must stay open (login, ESP32 boards, passcode verify…) goes in `WRITE_OPEN` with a reason — never bypass by header.

**Zones & machines** ([docs/zones-machines.md](docs/zones-machines.md))
- Anything that **lists** machines/records goes through `zMachines()` / `zRecords()` / `zPmMachines()` / `machineOptGroups()` — reaching for `MACHINES` or `allRecords` directly has leaked other zones into the UI repeatedly. Change zone only via `switchZone()`.
- `m.zone` is derived from `group` — never hand-write `zone:` on a machine. Machine codes are global, immutable keys (records, passcodes, QR, xls maps).
- `hidden: true` retires a machine: it must drop out of every displayed list, but still accepts writes and keeps records. `/api/summary` and `/api/pm/machines` still return hidden machines — filter them yourself.
- Display name / order can be overridden from the web (`store.machineNames`, `store.machineOrder`) — editing `name:` in code changes nothing for a renamed machine.
- ALL MACHINE / KOITO / NAL / MAKITA / ROBOT_SOLDERING machines are generated from factory workbooks (`zones/ALLMACHINE/`) — re-run the extractor, never hand-type. FIXTURE is a separate monthly module, not in `MACHINES`.

**Realtime & frontend**
- SSE events are payload-free "go refetch" pings (that is why the server coalesces them) — don't put data on them.
- A frontend change reaches nobody until their page reloads (version bar via `APP_VER`) — verify against the API.
- Every page is exactly one screen tall; only `.content` scrolls; `100dvh` never `100vh` — rules in [public/CLAUDE.md](public/CLAUDE.md).
- UI says "พื้นที่", never "โซน", and never prints the word "ZONE".

## Deep dives — อ่านก่อนแตะเรื่องนั้นๆ
**ไฟล์ใน `docs/` ไม่ได้ถูกโหลดอัตโนมัติ** — ถ้าจะแก้เรื่องไหน เปิดไฟล์ของเรื่องนั้นก่อนเสมอ

| จะแก้เรื่อง | อ่านไฟล์นี้ก่อน |
| --- | --- |
| **โครง server · storage/SQLite/WAL · auth/รหัสผ่าน/ชื่อพนักงาน · records API · SSE · Node 22 · ค่าเริ่มต้นแอดมิน** | [docs/architecture.md](docs/architecture.md) |
| **พื้นที่ (ZONE) ทั้ง 12 (+ ROBOT PICK & PLACE) · MACHINES · hidden · เปลี่ยนชื่อ/ลำดับเครื่อง · หน้า home (ENGINEER ต้องล็อกอิน + เห็นเฉพาะพื้นที่ตัวเอง · ALL MACHINE ไม่มีการ์ดกลุ่ม · FIXTURE เข้าผ่าน ICT/FCT/CUTTING) · Spare แยกพื้นที่** | [docs/zones-machines.md](docs/zones-machines.md) |
| หน้าเว็บทั้งหมด (app.js, spare.js, settings.js, i18n) | [public/CLAUDE.md](public/CLAUDE.md) — โหลดเองตอนแตะ `public/` |
| เมลแจ้งเตือน ผู้รับรายพื้นที่ mailShell · รายงาน PDF (report.js) | [docs/mail.md](docs/mail.md) |
| ฟอร์ม `.xls` ใบเช็ค, `xls_map.json`, อัปโหลดฟอร์มใหม่, Auto-Export, ลายเซ็น Leader/Supervisor | [docs/xls-forms.md](docs/xls-forms.md) |
| พื้นที่ SIS — เครื่อง/ใบเช็ค/PM/รูปคู่มือ | [docs/sis.md](docs/sis.md) |
| **ถามข้อมูล V7 — วงกลม Jarvis มุมขวาล่าง (`askbot.js` · `ask_v7.js`)** ค้น Serial / Yield / NG · เรียนคำใหม่จากที่คนกดเลือก · อ่าน V7 อย่างเดียวใน worker | [docs/ask-v7.md](docs/ask-v7.md) |
| Machine OEE, **OEE Dashboard `/oee-board` (สูตรชีต IEE)**, **log เครื่องที่เว็บดูดเอง (`machine_logs.js`)**, วันของกะ 07:00, รอบเปลี่ยนกาว | [docs/oee-traceability.md](docs/oee-traceability.md) |
| ปุ่มกล้อง/รูปที่ช่างถ่ายในใบเช็ค (Daily + PM) | [docs/check-photos.md](docs/check-photos.md) |
| QR หน้าเครื่อง, รหัสเครื่อง, หน้าพิมพ์ป้าย `/qr-print` | [docs/qr-passcode.md](docs/qr-passcode.md) |
| ป้าย QR ที่สร้างไว้แล้ว อยู่โฟลเดอร์ไหน (ระบบทำเองครบทุกเครื่อง แยกตามพื้นที่) | [ALL_QR/README.md](ALL_QR/README.md) |
| ไฟล์สำรอง `.bak_*` หายไปไหน / จะสำรองใหม่ยังไง | [_bak/README.md](_bak/README.md) |
| server ล่มแล้วลุกเอง, เปิดเองตอน logon, ไอคอนมุมขวาล่าง, รีสตาร์ท | [docs/auto-restart.md](docs/auto-restart.md) |
| ปุ่มกล้องใช้ไม่ได้ / จะทำ https / http ปลอดภัยไหม | [docs/https-camera.md](docs/https-camera.md) |
| ย้ายเซิร์ฟเวอร์ไปคอมเครื่องใหม่ | [docs/move-server.md](docs/move-server.md) |
| **git · ส่งอัปเดตไปเครื่องเซิร์ฟเวอร์ (`update_send.bat`) · auto-update · อะไรไม่อยู่ใน git** | [docs/git-update.md](docs/git-update.md) |
| รับได้กี่คน / ข้อมูลโตแล้วช้าไหม / จะย้ายไป Postgres–Docker ดีไหม | [docs/scale.md](docs/scale.md) |
| **"เหลืออะไรต้องปรับบ้าง" / ของค้าง** | [docs/todo.md](docs/todo.md) — ทำข้อไหนเสร็จให้ย้ายลงหัวข้อ "ทำแล้ว" พร้อมวันที่ |
| ระบบ fixture (FIXTURE + BOSCH + KOITO) เช็ครายเดือน | [docs/fixture.md](docs/fixture.md) |
| เพิ่มพื้นที่ (zone) ใหม่ | [zones/README.md](zones/README.md) |
| พื้นที่ ICT / FCT / CUTTING (กลุ่ม ALL MACHINE) · **Probe PIN กะดึก (ทุกพื้นที่ยกเว้น AUTOMATION)** | [docs/all-machine.md](docs/all-machine.md) |
| พื้นที่ KOITO / NAL / MAKITA — ใช้ใบชุดเดียวกับ FCT · **NAL แยกจาก KOITO 27 พ.ย. 2026** (แยกด้วยชื่อเครื่อง + แตกกลุ่ม NAL-20) | [zones/KOITO/README.md](zones/KOITO/README.md) · [zones/NAL/README.md](zones/NAL/README.md) · [zones/MAKITA/README.md](zones/MAKITA/README.md) |
| พื้นที่ ROBOT SOLDERING (APOLLO / JAPAN UNIX) | [docs/robot-soldering.md](docs/robot-soldering.md) |
| หน้า Shift Change Meeting + Revision Log | [docs/shift-revision.md](docs/shift-revision.md) |
| ใบขอ Setup / Change Model ของ Production (`/setup`, setup_req.js) | [docs/setup-requisition.md](docs/setup-requisition.md) |
| ปุ่มสถานะช่าง + Buzzer ESP32 ที่โต๊ะช่าง (ร้องตอน Production ขอ Setup) | [esp32/README.md](esp32/README.md) |
| **IoT — บอร์ด ESP32 อ่านไฟทาวเวอร์ เขียว/เหลือง/แดง ของเครื่อง → หน้า `/iot`** (`iot.js` · ต่อสายใน esp32/README.md) | [docs/iot.md](docs/iot.md) |
| **รถหุ่นยนต์ส่งของวิ่งตามเส้น (`/robot`, `robot.js`)** — แผนที่ + แท็ก RFID · เรียกรถ/คิว · จอ Samkoon บนรถ · บอร์ด `esp32/robot_car` · **ต่อสาย** · รูปอุปกรณ์ `CAR_ROBOT/` | [docs/robot.md](docs/robot.md) |
| คลังอะไหล่ Spare Part (`/spare`, spare.js) — สิทธิ์เพิ่มอะไหล่ · หน้าเบิก/สั่งซื้อ/ประวัติ · **ส่งซ่อม / Calibration** (spare_repair.js) | [docs/spare.md](docs/spare.md) |
| **Monitor ผังไลน์สด AUTOMATION LINE 1 (`/monitor`, `monitor.js`)** — ตัวละครเดินตาม Setup/Daily/PM จริง · เครื่องเดิน/หยุด · Line Stop · Model · ภาพใน `public/monitor_img/` | [docs/monitor.md](docs/monitor.md) |
| **ตู้อะไหล่ล็อกไฟฟ้า 32 ตู้ (`locker.js`)** — เบิก/เติมแล้วตู้เปิด · บอร์ด `esp32/spare_locker` · แท็บเล็ต `?kiosk=1` · **ทำเก็บไว้ ปิดอยู่** เปิดที่ Spare → 🗄️ ตู้อะไหล่ | [docs/spare-locker.md](docs/spare-locker.md) |
| บันทึกหยุดไลน์ (`/linestop`, line_stop.js) · Export ชีต OEE Loss · ทุกพื้นที่ยกเว้น AUTOMATION ใบแจ้ง Production+ช่างแบบ SIS (ธงเดียวกัน · บอร์ด SIS ร้องให้ ROBOT SOLDERING) · เพิ่มเครื่องจากแถบข้าง · SIS ปิดงานต้องสแกน QR ที่เครื่อง · สมัครบัญชี Production ในหน้า + บัญชี AUTOMATION ที่ระบบสร้างให้ (`PROD_ACCOUNTS`) | [docs/line-stop.md](docs/line-stop.md) |
| **หน้ารวมทุกพื้นที่ `/hub` (`hub_board.js`)** — Line Stop + Setup ทุกพื้นที่ · ติดดาว · แจ้งเตือนบอกพื้นที่ · ใครกำลังทำอะไร (หัวการ์ตูน `public/hub_img/`) · **MONITOR ของพื้นที่อื่น `/monitor?zone=` = หน้านี้โหมดพื้นที่เดียว + Fixture ที่ใช้อยู่** | [docs/hub.md](docs/hub.md) |
| สร้างเครื่องใหม่ / แก้รายการ Daily-PM จากหน้าเว็บ · รหัสเครื่องสุ่มอัตโนมัติ · เรียงเลขข้อใหม่ | [docs/checklist-editor.md](docs/checklist-editor.md) |
| คู่มือการใช้งานที่แจกหน้างาน (Word/Excel/PDF ใน `man/`) · **WI ตามฟอร์มโรงงาน 8 เล่มใน `WI/` (`make_wi.js`)** | [docs/manual.md](docs/manual.md) |

## Repo conventions to know

- **This file is the index — keep it short.** New knowledge goes in **the file that owns that topic**, never here
  unless it is a cross-cutting rule that has already broken something. `public/CLAUDE.md` auto-loads when a file under
  `public/` is touched; `docs/*.md` never auto-load, so every docs file must be linked from the table above.
  Links inside `docs/` are one level down — `../server.js`, not `server.js`.
- **Git: untracked files here are the factory's data.** Never `git clean`, `git reset --hard`, `git checkout .`,
  or `git add -f` in this folder. Remote `origin` = **private** GitHub `NONNYA007/maint` (26 Oct 2026, user's call — code
  only, the whitelist `.gitignore` keeps data out); push only when the user asks, never make it public. Updates reach
  the server PC through `update_send.bat` (one encrypted file on the shared drive) — run it only when the user says
  "อัปเดต" ([docs/git-update.md](docs/git-update.md)). Never add a route that accepts code or update files over HTTP.
- **Back up before large edits** (git tracks code only, and `_bak/` is the restore point people here know), into `_bak/` mirroring the path:
  `mkdir -p _bak/server.js && cp server.js "_bak/server.js/server.js.bak_<label>"` (`public/app.js` →
  `_bak/public/app.js/`). Never in `public/` — it is served over HTTP. Existing `.bak_*` are restore points, not clutter.
- **Everything Thai-facing.** Comments, UI strings, errors, DB view column names are Thai; identifiers are English.
  Don't translate existing Thai.
- `config.local.json`, `db/`, `uploads/`, `*_images/`, `trace_snapshot/` are runtime data — excluded from Docker builds,
  not present on a fresh checkout.
