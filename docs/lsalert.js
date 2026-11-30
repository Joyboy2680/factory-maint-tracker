/* ===== Pop up แจ้งเครื่องหยุด — รอช่างรับงาน (24 พ.ย. 2026) =====
 * หน้างาน: "เวลาแจ้งให้หน้าจอของคนที่อยู่หรือเปิด ZONE นี้ เด้ง POP UP แจ้งเตือนค้างไว้จนกว่าช่างจะกดรับ แล้วให้ ESP32 ของ SIS ร้อง
 *   เมื่อช่างกดรับให้กรอกรหัส USER แล้วกรองว่าเป็นใคร แล้วกดตกลง เวลาเริ่มนับ เมื่อทำเสร็จก็กดเสร็จ เวลาหยุด" · "ในกรณีมา 3 อันติดแก้ไงดี" · "ทำให้ง่ายต่อการใช้"
 *
 * - ใช้กับพื้นที่ที่ไลน์ Line Stop ตั้ง alert: true (line_stop.js · ตอนนี้ SIS) — พื้นที่อื่น server ตอบ enabled:false แล้วไฟล์นี้เงียบ
 * - พื้นที่ = currentZone ของหน้า Daily (app.js) หรือ ?zone= ของหน้าอื่น (Line Stop · Setup · หน้าแรก)
 * - ถามทุก 8 วิ (ไม่เปิด EventSource เพิ่ม — เบราว์เซอร์ให้ต่อพร้อมกันได้แค่ 6 สายต่อเครื่อง หน้าเดิมใช้ไปแล้วหนึ่ง)
 * - มีใบรอช่าง = กล่องเด้งกลางจอค้างไว้ · หลายใบ = เรียงในกล่องเดียว (เก่าสุดก่อน) รับทีละใบ · ใบใหม่มา = ติ๊ดในเบราว์เซอร์ + กล่องเด้งอีกครั้ง
 *   "ย่อไว้ 1 นาที" = ซ่อนชั่วคราว (เหลือป้ายแดงด้านบน) แล้วเด้งกลับเอง — ไม่มีปุ่มปิดถาวร จนกว่าช่างจะรับครบ
 * - รับงาน = ใส่เลขพนักงาน → เห็นชื่อ → ตกลง (จำเลขไว้ในเครื่อง ครั้งหน้าเติมให้ แต่ยังต้องกดตกลงเอง)
 * - กำลังซ่อม = ป้ายฟ้าด้านบน + นาฬิกาเดิน · กด "ซ่อมเสร็จ" ใส่วิธีแก้ (แตะเลือกที่เคยใส่ได้) = หยุดเวลา
 * - หน้าจอล็อกอินเปิดอยู่ = ไม่เด้งทับ (โชว์แค่ป้าย) · กล่องเปิดอยู่ = appver.js ไม่รีเฟรชหน้า (.lsa-ov)
 * - จอที่แจ้งเอง ไม่เด้งใส่ตัวเอง (25 พ.ย. 2026 หน้างาน: "ทำให้เฉพาะเครื่องที่ขอไม่เด้ง POP UP ได้ไหม เน้นว่าเฉพาะ")
 *   linestop.js / setup.js เรียก lsAlertMine("L"|"S", ids) หลังส่งสำเร็จ → จำใน localStorage.lsa_mine (ของเครื่องนี้เท่านั้น · 3 วันลืมเอง)
 *   ใบของตัวเอง = ไม่เด้ง ไม่ติ๊ด · เหลือป้ายเทา "📨 แจ้งจากเครื่องนี้" ด้านบน กดดูได้ · จออื่นทุกจอยังเด้งเหมือนเดิม · ใบของคนอื่นยังเด้งที่จอนี้
 * - เด้งเองเฉพาะจอช่าง (27 พ.ย. 2026 หน้างาน: "production เวลาแจ้ง ไม่ต้องขึ้น pop up ได้ไหม ให้ขึ้นแค่ช่าง · มันเด้งไปแจ้งเครื่องอื่นด้วย")
 *   จอช่าง = เข้าสู่ระบบด้วยบัญชีที่ไม่ใช่ผู้เยี่ยมชม และไม่ใช่บัญชี Production (dept "PROD") — ถาม /api/auth/me ครั้งเดียวต่อ token
 *   จออื่น (ไม่ได้เข้าสู่ระบบ = จอ Production ที่แจ้งโดยไม่ล็อกอิน · ผู้เยี่ยมชม · บัญชี Production) = ไม่เด้ง ไม่ติ๊ด เหลือป้ายเทาไม่กระพริบด้านบน กดดูได้
 *   เปิดเองยังได้ทุกจอ (lsAlertOpen จากแถว "รอช่าง" ของหน้า Line Stop · ลิงก์ ?close= จากการสแกน QR) */
(function () {
  if (window.__lsAlert) return; window.__lsAlert = 1;
  const POLL = 8000, SNOOZE = 60000;
  /* เด้ง Pop up เฉพาะหน้า Line Stop กับ Setup (28 พ.ย. 2026 หน้างาน: "pop up แจ้งเตือน เอาไว้ 3 zone ALL AREA, Setup, Line stop
   *   ให้แจ้งเตือนไปที่หน้านั้น … เอากระดิ่งมาก็ได้แต่ขึ้นแค่เลขพอไม่ต้องเตือน อยากกดเดียวกดเข้าไปดูเองในหน้า ระหว่างเข้า ZONE กันรก")
   * ALL AREAS (/hub) มีกระดิ่งของตัวเอง ไม่ได้โหลดไฟล์นี้ · หน้าอื่น (หน้าแรกของพื้นที่ · Daily) = กระดิ่งเลขเดียว ไม่เด้ง ไม่ติ๊ด ไม่กระพริบ */
  const LOUD = /^\/(linestop|setup)(\.html)?\/?$/i.test(location.pathname);
  /* กระดิ่งกางรายการเหมือน ALL AREAS (28 พ.ย. 2026 หน้างาน: "กระดิ่งเอาไว้เหมือน All AREA ได้ไหม ตอนกดกระดิ่งเข้าไปมันไม่มีค่าที่เคยกรอกไว้")
   * รอบแรกเอากล่อง Pop up มากางใต้กระดิ่ง → หน้างาน: "กดกระดิ่งมันไม่ได้ขึ้นหน้านี้ (ใบรายการเครื่องหยุด) มันขึ้นอีกอันที่ผมบอกให้เอาออก"
   * ตอนนี้ = รายการธรรมดา (ไม่มีฟอร์มในนั้น) · แตะแถว = ไปหน้า Line Stop แล้วเปิด "ใบรายการเครื่องหยุด" ของใบนั้นเลย
   *   (/linestop?zone=&open=<id>&day= · linestop.js OPEN_ID) — ค่าที่เคยกรอกอยู่ในใบครบ · รับงาน / ซ่อมเสร็จ ทำในใบนั้น
   * ขอ Setup = เปิดใบ Setup · แตะนอกรายการ / Esc / ✕ = หุบ */
  let dropOpen = false, dp = null;
  const $q = (s, r) => (r || document).querySelector(s);
  const esc = (s) => (s == null ? "" : String(s)).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ls = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const tsMs = (s) => new Date(/T/.test(String(s)) ? String(s) : String(s).replace(" ", "T")).getTime();
  const hm = (s) => String(s || "").slice(11, 16);
  const hmLocal = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };   // ใบ Setup เก็บเวลาเป็น ISO (UTC)
  function zoneNow() {
    try { if (typeof currentZone !== "undefined" && currentZone) return String(currentZone).toUpperCase(); } catch {}
    return String(new URLSearchParams(location.search).get("zone") || "").toUpperCase();
  }
  async function call(url, body) {
    const h = { "Content-Type": "application/json" };
    try { const t = sessionStorage.getItem("dcm_token"); if (t) h["x-auth-token"] = t; } catch {}
    let r;
    try { r = await fetch(url, body ? { method: "POST", headers: h, body: JSON.stringify(body) } : { headers: h, cache: "no-store" }); }
    catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
    const j = await r.json().catch(() => null);
    if (!j) throw new Error("เซิร์ฟเวอร์ตอบไม่ถูกต้อง (" + r.status + ")");
    return j;
  }
  const dur = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`;
  };
  // เวลาเครื่อง server กับเครื่องนี้อาจไม่ตรง — เทียบด้วย now ที่ server ส่งมา
  let skew = 0;
  // ใบที่แจ้งจากเครื่องนี้ { "L12": เวลาที่จำ, "S40": … } — L = ใบแจ้งเครื่องหยุด · S = ใบขอ Setup
  const MINE_KEEP = 3 * 864e5;
  function mineMap() {
    let m = {};
    try { m = JSON.parse(ls.get("lsa_mine") || "{}") || {}; } catch { m = {}; }
    const t = Date.now(); Object.keys(m).forEach((k) => { if (!(t - m[k] < MINE_KEEP)) delete m[k]; });
    return m;
  }
  const isMine = (k) => !!mineMap()[k];
  /* กุญแจ QR ที่เพิ่งสแกนหน้าเครื่อง (app.js qrRoleGate → sessionStorage lsa_qr · 26 พ.ย. 2026) — ปิดงานไลน์ scanClose (SIS) ต้องใช้
   * อายุ 30 นาที · ใช้ได้เฉพาะใบของเครื่องเดียวกับที่สแกน · ส่งในช่อง qrToken (audit.js ไม่จดคีย์ที่มีคำว่า token) */
  function qrFor(a) {
    let j = null;
    try { j = JSON.parse(sessionStorage.getItem("lsa_qr") || "null"); } catch {}
    return a && j && j.k && j.m === a.machine && Date.now() - (+j.at || 0) < 30 * 60e3 ? String(j.k) : "";
  }
  window.lsAlertMine = (kind, ids) => {
    const m = mineMap();
    (Array.isArray(ids) ? ids : [ids]).forEach((id) => { if (id) m[String(kind) + id] = Date.now(); });
    ls.set("lsa_mine", JSON.stringify(m));
  };

  /* ---------- CSS ---------- */
  const css = `
.lsa-ov{position:fixed;inset:0;z-index:9000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(15,23,42,.62);}
.lsa-ov[hidden]{display:none}
.lsa-card{width:min(560px,100%);max-height:calc(100dvh - 32px);display:flex;flex-direction:column;border-radius:16px;overflow:hidden;
  background:#fff;color:#0f172a;box-shadow:0 18px 60px rgba(0,0,0,.4);font-family:inherit;border:3px solid #dc2626;}
.lsa-head{display:flex;align-items:center;gap:10px;padding:14px 16px;background:#dc2626;color:#fff;}
.lsa-head b{font-size:18px;line-height:1.25}
.lsa-head .lsa-n{margin-left:auto;min-width:34px;height:34px;border-radius:17px;background:#fff;color:#b91c1c;font-weight:800;font-size:18px;display:flex;align-items:center;justify-content:center;padding:0 8px}
.lsa-bell{font-size:26px;animation:lsaRing 1.2s ease-in-out infinite}
.lsa-head.fixing{background:#2563eb}
.lsa-head.fixing .lsa-bell{animation:none}
.lsa-head.fixing .lsa-n{color:#1d4ed8}
.lsa-card:has(.lsa-head.fixing){border-color:#2563eb}
@keyframes lsaRing{0%,100%{transform:rotate(0)}15%{transform:rotate(14deg)}30%{transform:rotate(-12deg)}45%{transform:rotate(8deg)}60%{transform:rotate(0)}}
.lsa-body{overflow:auto;padding:12px;display:flex;flex-direction:column;gap:10px;min-height:0}
.lsa-sec{font-size:13px;font-weight:800;color:#475569;margin:4px 2px 0}
.lsa-it{border:1px solid #e2e8f0;border-left:6px solid #f97316;border-radius:12px;padding:12px;background:#fff7ed;display:flex;flex-direction:column;gap:6px}
.lsa-it.fix{border-left-color:#2563eb;background:#eff6ff}
.lsa-top{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.lsa-mc{font-size:19px;font-weight:800}
.lsa-t{margin-left:auto;font-size:13px;color:#9a3412;font-weight:700;white-space:nowrap}
.lsa-it.fix .lsa-t{color:#1d4ed8}
.lsa-iss{font-size:15px;line-height:1.45;word-break:break-word}
.lsa-meta{font-size:12.5px;color:#64748b;display:flex;gap:4px 12px;flex-wrap:wrap}
.lsa-go{align-self:stretch;min-height:46px;border:0;border-radius:10px;background:#16a34a;color:#fff;font:inherit;font-size:16px;font-weight:800;cursor:pointer}
.lsa-go.blue{background:#2563eb}
a.lsa-go{display:flex;align-items:center;justify-content:center;text-decoration:none;text-align:center;padding:0 12px}
.lsa-go.purple{background:#7c3aed}
.lsa-it.su{border-left-color:#7c3aed;background:#f5f3ff}
.lsa-it.su .lsa-t{color:#6d28d9}
.lsa-go:disabled{opacity:.45;cursor:not-allowed}
.lsa-form{display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;background:#fff;border:1px dashed #94a3b8}
.lsa-form label{font-size:13px;font-weight:700;color:#334155;display:flex;flex-direction:column;gap:4px}
.lsa-form input,.lsa-form textarea{font:inherit;font-size:18px;padding:10px 12px;border:2px solid #94a3b8;border-radius:10px;background:#fff;color:#0f172a;width:100%;box-sizing:border-box}
.lsa-form textarea{font-size:15px;resize:vertical}
.lsa-who{font-size:16px;font-weight:800;min-height:24px}
.lsa-who.ok{color:#15803d}.lsa-who.bad{color:#b91c1c}
.lsa-row{display:flex;gap:8px}
.lsa-row .lsa-go{flex:1}
.lsa-x{min-height:46px;padding:0 16px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#334155;font:inherit;font-weight:700;cursor:pointer}
.lsa-chips{display:flex;flex-wrap:wrap;gap:6px}
.lsa-chip{font:inherit;font-size:13px;padding:6px 10px;border:1px solid #93c5fd;border-radius:999px;background:#fff;color:#1d4ed8;cursor:pointer}
.lsa-chip.on{background:#2563eb;color:#fff;border-color:#2563eb}
.lsa-err{color:#b91c1c;font-size:13px;font-weight:700;min-height:0}
.lsa-scan{font-size:13px;font-weight:700;padding:8px 10px;border-radius:10px;background:#fef3c7;color:#92400e;border:1px solid #fcd34d}
.lsa-scan.ok{background:#dcfce7;color:#166534;border-color:#86efac}
.lsa-ov .lsa-form label.lsa-rescan{position:relative;display:block;font-size:14px;font-weight:700;color:#92400e;cursor:pointer;overflow:hidden}
.lsa-rescan input{position:absolute;inset:0;opacity:0;cursor:pointer;font-size:0}
.lsa-rescan.busy{opacity:.7;cursor:wait}
.lsa-livebtn{display:block;width:100%;text-align:left;font-family:inherit;font-size:14px;cursor:pointer}
.lsa-cam{position:fixed;inset:0;z-index:9100;background:#000;display:flex;align-items:center;justify-content:center;overflow:hidden}
.lsa-cam video{width:100%;height:100%;object-fit:cover}
.lsa-cam-frame{position:absolute;left:50%;top:50%;width:min(68vw,68dvh,340px);aspect-ratio:1;transform:translate(-50%,-50%);border-radius:18px;box-shadow:0 0 0 100vmax rgba(0,0,0,.45);outline:3px solid #fde047;outline-offset:-3px}
.lsa-cam-top{position:absolute;top:0;left:0;right:0;padding:calc(14px + env(safe-area-inset-top,0px)) 16px 14px;display:flex;flex-direction:column;gap:2px;color:#fff;text-align:center;background:linear-gradient(rgba(0,0,0,.65),transparent)}
.lsa-cam-top b{font-size:18px} .lsa-cam-top span{font-size:15px;opacity:.9}
.lsa-cam-msg{position:absolute;left:16px;right:16px;bottom:calc(92px + env(safe-area-inset-bottom,0px));text-align:center;color:#fff;font-size:15px;font-weight:700;text-shadow:0 1px 3px #000}
.lsa-cam-msg.bad{color:#fecaca;background:rgba(127,29,29,.85);border-radius:12px;padding:10px 12px;text-shadow:none}
.lsa-cam-x{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(24px + env(safe-area-inset-bottom,0px));font:inherit;font-size:16px;font-weight:800;min-height:50px;padding:0 26px;border-radius:999px;border:0;background:#fff;color:#0f172a;cursor:pointer}
body.dark .lsa-ov .lsa-form label.lsa-rescan{color:#fde68a}
.lsa-foot{display:flex;gap:8px;align-items:center;padding:10px 12px;border-top:1px solid #e2e8f0;background:#f8fafc;flex-wrap:wrap}
.lsa-foot a{font-size:13px;font-weight:700;color:#2563eb;text-decoration:none}
.lsa-foot .lsa-x{margin-left:auto;min-height:38px}
.lsa-pill{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:8999;display:flex;gap:6px;max-width:calc(100vw - 24px)}
.lsa-pill[hidden]{display:none}
@media (max-width:560px){
.lsa-pill{top:auto;bottom:calc(12px + env(safe-area-inset-bottom,0px))}
body:has(.lsa-pill:not([hidden])) .content,body:has(.lsa-pill:not([hidden])) .hb-main{padding-bottom:calc(64px + env(safe-area-inset-bottom,0px))}
body:has(.modal:not(.hidden),.sx-modal:not([hidden]),.nice-overlay:not(.hidden),.ob-modal:not([hidden]),#fxModal:not(.hidden),#ubarBox,.sidebar.expanded) .lsa-pill{display:none}
}
.lsa-pill button{font:inherit;font-size:13px;font-weight:800;padding:7px 14px;border:0;border-radius:999px;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lsa-pill .p-wait{background:#dc2626;color:#fff;animation:lsaBlink 1s step-end infinite}
.lsa-pill .p-fix{background:#2563eb;color:#fff}
.lsa-pill .p-mine{background:#475569;color:#fff}
.lsa-pill .p-bell{background:#fff;color:#0f172a;border:1px solid #fca5a5;padding:6px 12px}
.lsa-pill .p-bell.on{box-shadow:0 0 0 3px rgba(220,38,38,.25),0 4px 16px rgba(0,0,0,.25)}
.lsa-pill .p-bell i{font-style:normal;font-size:12.5px;color:#1d4ed8}
.lsa-dp{position:fixed;top:52px;left:50%;transform:translateX(-50%);z-index:8999;width:min(440px,calc(100vw - 24px));max-height:calc(100dvh - 68px);display:flex;flex-direction:column;
  background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 18px 50px rgba(15,23,42,.35);overflow:hidden;font-family:inherit}
.lsa-dp[hidden]{display:none}
.lsa-dp-h{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #e2e8f0}
.lsa-dp-h b{font-size:15px}
.lsa-dp-x{margin-left:auto;width:34px;height:34px;border:0;border-radius:8px;background:#f1f5f9;color:#334155;font-size:15px;cursor:pointer}
.lsa-dp-b{overflow:auto;padding:8px;display:flex;flex-direction:column;gap:6px;min-height:0}
.lsa-dp-s{font-size:12.5px;font-weight:800;color:#475569;margin:4px 4px 0}
.lsa-dp-s b{color:#0f172a}
.lsa-dp-e{margin:10px;color:#64748b;font-size:13.5px;text-align:center}
.lsa-dr{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:10px;border:1px solid #e2e8f0;border-left:5px solid #dc2626;background:#fff7f7;color:#0f172a;text-decoration:none}
.lsa-dr.fix{border-left-color:#2563eb;background:#eff6ff}
.lsa-dr.su{border-left-color:#7c3aed;background:#f5f3ff}
.lsa-dr:hover{border-color:#94a3b8}
.lsa-dr-i{font-size:20px;flex:none}
.lsa-dr-m{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.lsa-dr-m b{font-size:14.5px;overflow-wrap:anywhere}
.lsa-dr-m span{font-size:13px;overflow-wrap:anywhere}
.lsa-dr-m small{font-size:11.5px;color:#64748b}
.lsa-dr-t{display:flex;flex-direction:column;align-items:flex-end;gap:2px;flex:none;font-size:12px;color:#9a3412;white-space:nowrap}
.lsa-dr.fix .lsa-dr-t{color:#1d4ed8} .lsa-dr.su .lsa-dr-t{color:#6d28d9}
.lsa-dr-t em{font-style:normal;font-weight:800;font-size:12.5px;color:#fff;background:#0f172a;padding:3px 8px;border-radius:7px}
.lsa-dp-f{padding:8px 12px;border-top:1px solid #e2e8f0;background:#f8fafc}
.lsa-dp-f a{font-size:13px;font-weight:700;color:#2563eb;text-decoration:none}
body.dark .lsa-dp{background:#0f172a;color:#e2e8f0;border-color:#334155}
body.dark .lsa-dp-h,body.dark .lsa-dp-f{border-color:#1e293b} body.dark .lsa-dp-f{background:#0b1220}
body.dark .lsa-dp-x{background:#1e293b;color:#e2e8f0} body.dark .lsa-dp-s{color:#94a3b8} body.dark .lsa-dp-s b{color:#e2e8f0}
body.dark .lsa-dr{background:#3b1d0e;border-color:#7c2d12;border-left-color:#ef4444;color:#f1f5f9}
body.dark .lsa-dr.fix{background:#13244a;border-color:#1e3a8a;border-left-color:#3b82f6}
body.dark .lsa-dr.su{background:#241a3d;border-color:#4c1d95;border-left-color:#8b5cf6}
body.dark .lsa-dr-m small{color:#94a3b8} body.dark .lsa-dr-t{color:#fdba74} body.dark .lsa-dr.fix .lsa-dr-t{color:#93c5fd} body.dark .lsa-dr.su .lsa-dr-t{color:#c4b5fd}
body.dark .lsa-dr-t em{background:#e2e8f0;color:#0f172a}
@media (max-width:560px){.lsa-dp{top:auto;bottom:calc(62px + env(safe-area-inset-bottom,0px));max-height:calc(100dvh - 80px - env(safe-area-inset-bottom,0px))}}
.lsa-pill .p-bell b{display:inline-block;min-width:22px;margin-left:2px;padding:0 6px;border-radius:999px;background:#dc2626;color:#fff;font-size:12.5px;line-height:20px;text-align:center}
body.dark .lsa-pill .p-bell{background:#1e293b;color:#e2e8f0;border-color:#7f1d1d}
.lsa-mine{display:inline-block;font-size:12px;font-weight:800;padding:2px 8px;border-radius:999px;background:#e2e8f0;color:#334155}
body.dark .lsa-mine{background:#334155;color:#e2e8f0}
@keyframes lsaBlink{50%{background:#7f1d1d}}
body.dark .lsa-card{background:#0f172a;color:#e2e8f0}
body.dark .lsa-it{background:#3b1d0e;border-color:#7c2d12;border-left-color:#f97316}
body.dark .lsa-it.fix{background:#13244a;border-color:#1e3a8a;border-left-color:#3b82f6}
body.dark .lsa-it.su{background:#241a3d;border-color:#4c1d95;border-left-color:#8b5cf6}
body.dark .lsa-it.su .lsa-t{color:#c4b5fd}
body.dark .lsa-t{color:#fdba74} body.dark .lsa-it.fix .lsa-t{color:#93c5fd}
body.dark .lsa-meta,body.dark .lsa-sec{color:#94a3b8}
body.dark .lsa-form{background:#0b1220;border-color:#475569}
body.dark .lsa-form label{color:#cbd5e1}
body.dark .lsa-form input,body.dark .lsa-form textarea{background:#020617;color:#f1f5f9;border-color:#475569}
body.dark .lsa-x{background:#1e293b;color:#e2e8f0;border-color:#475569}
body.dark .lsa-foot{background:#0b1220;border-color:#1e293b}
body.dark .lsa-chip{background:#172554;color:#dbeafe;border-color:#3b82f6}
body.dark .lsa-who.ok{color:#4ade80} body.dark .lsa-who.bad,body.dark .lsa-err{color:#fca5a5}
body.dark .lsa-scan{background:#422006;color:#fde68a;border-color:#a16207} body.dark .lsa-scan.ok{background:#052e16;color:#bbf7d0;border-color:#15803d}
@media (max-width:480px){.lsa-ov{padding:0;align-items:stretch}.lsa-card{height:100vh;height:100dvh;max-height:100dvh;border-radius:0;border-width:0}.lsa-mc{font-size:17px}
  .lsa-body{flex:1;padding:10px}.lsa-it{padding:10px}.lsa-form{padding:8px}
  .lsa-head{padding-top:max(14px,env(safe-area-inset-top,0px))}.lsa-foot{padding-bottom:max(10px,env(safe-area-inset-bottom,0px))}}
@media (prefers-reduced-motion:reduce){.lsa-bell,.lsa-pill .p-wait{animation:none}}`;

  /* ---------- state ---------- */
  let manual = false, ZONE = "", OFF = false, D = { wait: [], fixing: [], fixes: [] }, seen = null, snoozeTil = 0, form = null, lastZoneCheck = 0, timer = 0;
  let ov, pill;
  // จอช่างไหม (ดูหัวไฟล์) — จำผลตาม token · ถามไม่ได้ = ถือว่าไม่ใช่ (ไม่เด้ง) รอบหน้าค่อยถามใหม่
  let tech = false, techTok = null;
  async function checkTech() {
    let t = "";
    try { t = sessionStorage.getItem("dcm_token") || ""; } catch {}
    if (t === techTok) return;
    if (!t) { tech = false; techTok = t; return; }
    try {
      const r = await fetch("/api/auth/me", { headers: { "x-auth-token": t }, cache: "no-store" });
      const u = r.ok ? (await r.json()).user : null;
      tech = !!(u && u.role && u.role !== "guest" && u.dept !== "PROD");
      techTok = t;
    } catch { tech = false; }
  }
  function mount() {
    if (ov) return;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    ov = document.createElement("div"); ov.className = "lsa-ov"; ov.hidden = true; ov.setAttribute("role", "alertdialog"); ov.setAttribute("aria-modal", "true");
    pill = document.createElement("div"); pill.className = "lsa-pill"; pill.hidden = true;
    document.body.appendChild(ov); document.body.appendChild(pill);
    if (!LOUD) {
      dp = document.createElement("div"); dp.className = "lsa-dp"; dp.hidden = true; dp.setAttribute("role", "dialog"); dp.setAttribute("aria-label", "แจ้งเตือน");
      document.body.appendChild(dp);
      dp.addEventListener("click", (e) => { if (e.target.closest("[data-dpx]")) { dropOpen = false; draw(); } });
    }
    ov.addEventListener("click", onClick);
    ov.addEventListener("input", onInput);
    ov.addEventListener("change", onCam);
    pill.addEventListener("click", (e) => {
      if (!LOUD) { e.stopPropagation(); dropOpen = !dropOpen; draw(); return; }
      snoozeTil = 0; manual = true; draw(true);
    });
    // กระดิ่งกาง: แตะนอกรายการ / Esc = ปิด (กล้องสแกนอยู่นอกกล่อง ไม่นับ)
    document.addEventListener("click", (e) => {
      // ⚠ ปุ่มในกล่องถูกวาดใหม่ทันทีที่กด (draw) → e.target หลุดจากหน้าไปแล้ว ต้องไม่นับว่าแตะนอกกล่อง
      if (LOUD || !dropOpen || !e.target.isConnected || dp.contains(e.target) || pill.contains(e.target)) return;
      dropOpen = false; draw();
    });
    document.addEventListener("keydown", (e) => { if (!LOUD && dropOpen && e.key === "Escape") { dropOpen = false; draw(); } });
    setInterval(tickClock, 1000);
  }
  const loginOpen = () => { const l = document.getElementById("loginScreen"); return !!(l && !l.classList.contains("hidden") && l.offsetParent !== null); };

  /* ---------- draw ---------- */
  function itemHtml(a, kind) {
    const since = kind === "wait" ? a.at : a.fixStart;
    const f = form && form.id === a.id ? form : null;
    let act = "";
    if (kind === "wait") {
      act = f && f.kind === "accept" ? `<div class="lsa-form" data-form="${a.id}">
          <label>เลขพนักงานช่าง (username)<input type="text" inputmode="numeric" autocomplete="off" maxlength="10" data-no value="${esc(f.no)}" placeholder="เช่น 025887" /></label>
          <div class="lsa-who ${f.name ? "ok" : f.bad ? "bad" : ""}" data-who>${f.name ? "👤 " + esc(f.name) : f.bad ? esc(f.bad) : "ใส่เลขแล้วชื่อจะขึ้นตรงนี้"}</div>
          <div class="lsa-err" data-err>${esc(f.err || "")}</div>
          <div class="lsa-row"><button type="button" class="lsa-x" data-cancel>ยกเลิก</button>
            <button type="button" class="lsa-go" data-ok-accept="${a.id}" ${f.name && !f.busy ? "" : "disabled"}>${f.busy ? "กำลังบันทึก…" : "✔ ตกลง รับงาน"}</button></div>
        </div>`
        : `<button type="button" class="lsa-go" data-accept="${a.id}">🔧 รับงาน</button>`;
    } else {
      const tok = a.scan ? qrFor(a) : "";
      act = f && f.kind === "finish" ? `<div class="lsa-form" data-form="${a.id}">
          ${a.scan ? (tok ? `<div class="lsa-scan ok">✔ สแกน QR ที่เครื่องนี้แล้ว</div>`
            : liveCam() ? `<button type="button" class="lsa-scan lsa-rescan lsa-livebtn" data-live="${a.id}">📷 ปิดงานต้องสแกน QR ที่เครื่องนี้ — แตะเพื่อเปิดกล้อง</button>`
            : `<label class="lsa-scan lsa-rescan${f.scanning ? " busy" : ""}">${f.scanning ? "⏳ กำลังอ่าน QR…" : "📱 ปิดงานต้องสแกน QR ที่เครื่องนี้ — แตะตรงนี้เพื่อสแกน"}<input type="file" accept="image/*" capture="environment" data-cam="${a.id}" ${f.scanning ? "disabled" : ""} /></label>`) : ""}
          <label>การแก้ปัญหา<textarea rows="2" maxlength="300" data-fix placeholder="แตะเลือกด้านล่าง หรือพิมพ์วิธีแก้">${esc(f.fix)}</textarea></label>
          ${D.fixes.length ? `<div class="lsa-chips">${D.fixes.map((x, i) => `<button type="button" class="lsa-chip${splitFix(f.fix).includes(x) ? " on" : ""}" data-chip="${i}">${esc(x)}</button>`).join("")}</div>` : ""}
          <label>เลขพนักงานช่างที่รับงานนี้<input type="text" inputmode="numeric" autocomplete="off" maxlength="10" data-fno value="${esc(f.no || "")}" placeholder="ไม่ต้องใส่ถ้าเข้าสู่ระบบอยู่" /></label>
          <div class="lsa-err" data-err>${esc(f.err || "")}</div>
          <div class="lsa-row"><button type="button" class="lsa-x" data-cancel>ยกเลิก</button>
            <button type="button" class="lsa-go blue" data-ok-finish="${a.id}" ${f.busy ? "disabled" : ""}>${f.busy ? "กำลังบันทึก…" : "✅ ยืนยัน ซ่อมเสร็จ"}</button></div>
        </div>`
        : `<button type="button" class="lsa-go blue" data-finish="${a.id}">✅ ซ่อมเสร็จ</button>`;
    }
    return `<div class="lsa-it${kind === "fix" ? " fix" : ""}">
      <div class="lsa-top"><span class="lsa-mc">🛑 ${esc(a.name)}</span>${kind === "wait" && isMine("L" + a.id) ? `<span class="lsa-mine">📨 แจ้งจากเครื่องนี้</span>` : ""}
        <span class="lsa-t" data-since="${esc(since)}">${kind === "wait" ? "รอมา" : "⏱ ซ่อมมา"} <b>${dur(Date.now() + skew - tsMs(since))}</b></span></div>
      <div class="lsa-iss">${esc(a.issue)}</div>
      <div class="lsa-meta"><span>แจ้ง ${hm(a.at)}</span><span>✍️ ${esc(a.by)}</span>${a.model ? `<span>Model ${esc(a.model)}</span>` : ""}${kind === "fix" ? `<span>🔧 ${esc(a.tech)} · รับงาน ${hm(a.fixStart)}</span>` : ""}</div>
      ${act}</div>`;
  }
  /* ใบขอ Setup (SIS · 24 พ.ย. 2026) — รับงานที่หน้า /setup ตามขั้นตอนเดิม (ใบ Setup มีขั้นตอนของตัวเอง) */
  function setupHtml(q) {
    return `<div class="lsa-it su">
      <div class="lsa-top"><span class="lsa-mc">🔧 ${esc(q.machineName || q.machine)}</span>${isMine("S" + q.id) ? `<span class="lsa-mine">📨 ขอจากเครื่องนี้</span>` : ""}
        <span class="lsa-t" data-since="${esc(q.at)}">รอมา <b>${dur(Date.now() + skew - tsMs(q.at))}</b></span></div>
      <div class="lsa-iss">ขอ Setup${q.toModel ? ` → รุ่น <b>${esc(q.toModel)}</b>` : ""}${q.groupName ? ` · ${esc(q.groupName)}` : ""}</div>
      <div class="lsa-meta"><span>แจ้ง ${hmLocal(q.at)}</span>${q.requestBy ? `<span>✍️ ${esc(q.requestBy)}</span>` : ""}</div>
      <a class="lsa-go purple" href="/setup?zone=${encodeURIComponent(ZONE)}&id=${encodeURIComponent(q.id)}">📋 เปิดใบ Setup เพื่อรับงาน</a></div>`;
  }
  // หน้าต่างกรอกของหน้านั้นเปิดอยู่ (ใบเช็ค Daily · ใบแจ้ง Line Stop · ใบ Setup) = ไม่เด้งทับ
  const busyForm = () => !!document.querySelector(".modal:not(.hidden), .sx-modal:not(.hidden), .nice-modal:not(.hidden)");
  function draw(force) {
    if (!ov) return;
    const w = D.wait, fx = D.fixing, su = D.setup || [];
    const hasForm = form && ov.contains(ov.querySelector(`[data-form="${form.id}"]`));
    // ใบที่แจ้งจากเครื่องนี้เองไม่นับว่าต้องเด้ง (เปิดดูเองได้จากป้าย) — urgent = ใบของคนอื่นเท่านั้น
    const ow = w.filter((a) => !isMine("L" + a.id)), osu = su.filter((q) => !isMine("S" + q.id));
    const mineN = w.length - ow.length + su.length - osu.length;
    const urgent = tech && LOUD ? ow.length + osu.length : 0, all = w.length + su.length;   // จอที่ไม่ใช่ช่าง / หน้าที่ไม่ใช่ Line Stop-Setup = ไม่มีอะไรต้องเด้งเอง
    // เด้งเองเฉพาะตอนไม่มีหน้าต่างกรอกเปิดอยู่ (ใบเช็ค/ใบแจ้ง) — มีอยู่ = ป้ายแดงกระพริบด้านบน ปิดหน้าต่างแล้วค่อยเด้ง
    const show = LOUD && !!((urgent && Date.now() >= snoozeTil && !loginOpen() && !busyForm()) || ((manual || form) && (all || fx.length)));
    if (show && (!hasForm || force)) {
      ov.innerHTML = `<div class="lsa-card">
        <div class="lsa-head${all ? "" : " fixing"}"><span class="lsa-bell" aria-hidden="true">${all ? "🔔" : "🔧"}</span><b>${w.length ? "เครื่องหยุด — รอช่างรับงาน" : su.length ? "ขอ Setup — รอช่างรับงาน" : "กำลังซ่อม"}</b><span class="lsa-n">${all || fx.length}</span></div>
        <div class="lsa-body">
          ${w.length ? w.map((a) => itemHtml(a, "wait")).join("") : su.length || fx.length ? "" : `<div class="lsa-sec">✅ รับงานครบทุกใบแล้ว</div>`}
          ${su.length ? `<div class="lsa-sec">🔧 ขอ Setup — รอช่างรับงาน (${su.length})</div>` + su.map(setupHtml).join("") : ""}
          ${fx.length ? (all ? `<div class="lsa-sec">🔧 กำลังซ่อม (${fx.length})</div>` : "") + fx.map((a) => itemHtml(a, "fix")).join("") : ""}
        </div>
        <div class="lsa-foot"><a href="/linestop?zone=${encodeURIComponent(ZONE)}">📋 เปิดหน้าแจ้งเครื่องหยุด</a>
          <button type="button" class="lsa-x" data-snooze>${urgent ? "ย่อไว้ 1 นาที" : "ปิด"}</button></div></div>`;
      const inp = form && ov.querySelector(form.kind === "accept" ? "[data-no]" : "[data-fix]");
      // มือถือไม่โฟกัสให้เอง — คีย์บอร์ดเด้งบังปุ่มสแกน/ปุ่มยืนยันครึ่งจอ (27 พ.ย. 2026) · คอม (เมาส์) โฟกัสเหมือนเดิม
      const fine = !window.matchMedia || matchMedia("(pointer:fine)").matches;
      if (inp && force && fine && !form.scanning) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch {} }
    }
    ov.hidden = !show;
    // หน้าอื่น (หน้าแรกของพื้นที่ · Daily) = กระดิ่งเลขเดียว ไม่กระพริบ ไม่ติ๊ด · แตะ = ไปหน้า Line Stop / Setup ดูเอง
    if (!LOUD) {
      const n = w.length + (document.getElementById("setupAlertPill") ? 0 : su.length);   // หน้า Daily มีกระดิ่ง Setup ของตัวเองแล้ว ไม่นับซ้ำ
      const any = n || fx.length;
      pill.innerHTML = any ? `<button type="button" class="p-bell${dropOpen ? " on" : ""}" aria-expanded="${dropOpen}" title="${esc(n ? "รอช่างรับงาน — แตะเพื่อดูรายการ" : "กำลังซ่อม — แตะเพื่อดูรายการ")}">🔔 ${n ? `<b>${n}</b>` : `<i>🔧 ${fx.length}</i>`}</button>` : "";
      pill.hidden = !any;
      if (!any) dropOpen = false;
      drawDrop(w, fx, su);
      return;
    }
    // ป้ายด้านบน = ตอนกล่องไม่ได้เปิด
    const bits = [];
    const pw = tech ? "p-wait" : "p-mine";   // จอ Production = ป้ายเทา ไม่กระพริบ
    if (ow.length) bits.push(`<button type="button" class="${pw}">🛑 รอช่าง ${ow.length}</button>`);
    if (osu.length) bits.push(`<button type="button" class="${pw}">🔧 ขอ Setup ${osu.length}</button>`);
    if (mineN) bits.push(`<button type="button" class="p-mine">📨 แจ้งจากเครื่องนี้ · รอช่าง ${mineN}</button>`);
    if (fx.length) bits.push(`<button type="button" class="p-fix">🔧 กำลังซ่อม ${fx.length}</button>`);
    pill.innerHTML = bits.join("");
    pill.hidden = !bits.length || !ov.hidden;
  }
  // รายการในกระดิ่ง (หน้าอื่น) — แถวละใบ แตะ = เปิดใบนั้นในหน้า Line Stop / Setup
  function drawDrop(w, fx, su) {
    if (!dp) return;
    dp.hidden = !dropOpen;
    if (!dropOpen) return;
    const Z = encodeURIComponent(ZONE);
    const row = (a, kind) => `<a class="lsa-dr ${kind}" href="/linestop?zone=${Z}&open=${a.id}&day=${encodeURIComponent(a.day || "")}">
        <span class="lsa-dr-i" aria-hidden="true">${kind === "wait" ? "🛑" : "🔧"}</span>
        <span class="lsa-dr-m"><b>${esc(a.name)}</b><span>${esc(a.issue)}</span>
          <small>แจ้ง ${hm(a.at)} · ${esc(a.by)}${kind === "fix" ? ` · 🔧 ${esc(a.tech)}` : ""}</small></span>
        <span class="lsa-dr-t"><span data-since="${esc(kind === "wait" ? a.at : a.fixStart)}">${kind === "wait" ? "รอ" : "ซ่อม"} <b>${dur(Date.now() + skew - tsMs(kind === "wait" ? a.at : a.fixStart))}</b></span><em>เปิดใบ →</em></span></a>`;
    const suRow = (q) => `<a class="lsa-dr su" href="/setup?zone=${Z}&id=${encodeURIComponent(q.id)}">
        <span class="lsa-dr-i" aria-hidden="true">🔀</span>
        <span class="lsa-dr-m"><b>${esc(q.machineName || q.machine)}</b><span>ขอ Setup${q.toModel ? ` → ${esc(q.toModel)}` : ""}</span>${q.requestBy ? `<small>${esc(q.requestBy)}</small>` : ""}</span>
        <span class="lsa-dr-t"><span data-since="${esc(q.at)}">รอ <b>${dur(Date.now() + skew - tsMs(q.at))}</b></span><em>เปิดใบ →</em></span></a>`;
    const sus = document.getElementById("setupAlertPill") ? [] : su;
    dp.innerHTML = `<div class="lsa-dp-h"><b>🔔 แจ้งเตือน</b><button type="button" class="lsa-dp-x" data-dpx aria-label="ปิด" title="ปิด">✕</button></div>
      <div class="lsa-dp-b">
        ${w.length ? `<div class="lsa-dp-s">รอช่างรับงาน <b>${w.length}</b></div>` + w.map((a) => row(a, "wait")).join("") : ""}
        ${fx.length ? `<div class="lsa-dp-s">กำลังซ่อม <b>${fx.length}</b></div>` + fx.map((a) => row(a, "fix")).join("") : ""}
        ${sus.length ? `<div class="lsa-dp-s">ขอ Setup รอช่าง <b>${sus.length}</b></div>` + sus.map(suRow).join("") : ""}
        ${!w.length && !fx.length && !sus.length ? `<p class="lsa-dp-e">ไม่มีงานค้าง 👍</p>` : ""}
      </div>
      <div class="lsa-dp-f"><a href="/linestop?zone=${Z}">📋 เปิดหน้าแจ้งเครื่องหยุด</a></div>`;
  }
  function tickClock() {
    if (dp && !dp.hidden) dp.querySelectorAll("[data-since] b").forEach((b) => { b.textContent = dur(Date.now() + skew - tsMs(b.parentNode.dataset.since)); });
    if (!ov || ov.hidden) return;
    ov.querySelectorAll("[data-since] b").forEach((b) => { b.textContent = dur(Date.now() + skew - tsMs(b.parentNode.dataset.since)); });
  }
  const splitFix = (t) => String(t || "").split(/\s*[;\n]\s*/).map((x) => x.trim()).filter(Boolean);
  // วิธีแก้ที่ช่างกรอกไว้ในใบแล้ว (ช่องการแก้ปัญหาของหน้า Line Stop) — เติมให้ในกล่องซ่อมเสร็จ ไม่ต้องพิมพ์ซ้ำ
  const fixOf = (id) => ((D.fixing || []).find((x) => x.id === +id) || {}).fix || "";

  /* ---------- เสียงในเบราว์เซอร์ (เบราว์เซอร์บางตัวเงียบจนกว่าจะมีคนแตะหน้าจอครั้งแรก) ---------- */
  let actx = null;
  function beep() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.28, 0.56].forEach((t) => {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = "square"; o.frequency.value = 1320; g.gain.value = 0.08;
        o.connect(g); g.connect(actx.destination);
        o.start(actx.currentTime + t); o.stop(actx.currentTime + t + 0.16);
      });
    } catch {}
  }
  document.addEventListener("pointerdown", () => { try { if (actx && actx.state === "suspended") actx.resume(); } catch {} }, { passive: true });

  /* ---------- poll ---------- */
  async function poll() {
    clearTimeout(timer);
    try {
      const z = zoneNow();
      if (z !== ZONE) { ZONE = z; OFF = false; seen = null; form = null; }
      if (!ZONE || (OFF && Date.now() - lastZoneCheck < 60000)) return;
      if (document.hidden && seen) return;
      const r = await call("/api/linestop/alerts?zone=" + encodeURIComponent(ZONE));
      lastZoneCheck = Date.now();
      if (!r || !r.ok || !r.enabled) { OFF = true; D = { wait: [], fixing: [], fixes: [] }; if (ov) draw(); return; }
      OFF = false;
      mount();
      if (r.now) skew = tsMs(r.now) - Date.now();
      let setup = [];
      if (r.setup && !/^\/setup/.test(location.pathname)) {
        try { const p = await call("/api/setup/pending?zone=" + encodeURIComponent(ZONE)); setup = ((p && p.list) || []).filter((x) => x.status === "req"); } catch {}
      }
      D = { wait: r.wait || [], fixing: r.fixing || [], fixes: r.fixes || [], setup };
      const ids = new Set([...D.wait.map((a) => "L" + a.id), ...setup.map((a) => "S" + a.id)].filter((k) => !isMine(k)));   // ใบของเครื่องนี้ไม่ติ๊ด
      const fresh = seen && [...ids].some((k) => !seen.has(k));
      await checkTech();
      if (fresh && tech && LOUD) { snoozeTil = 0; beep(); }
      seen = ids;
      // ใบที่เปิดฟอร์มค้างไว้ถูกคนอื่นรับ/ปิดไปแล้ว = ปิดฟอร์ม
      if (form && !(form.kind === "accept" ? D.wait : D.fixing).some((a) => a.id === form.id)) form = null;
      draw(!form);
    } catch { /* เน็ตกระตุก = รอบหน้าค่อยลองใหม่ */ }
    finally { timer = setTimeout(poll, ZONE ? POLL : 1500); }   // หน้า Daily ยังไม่รู้พื้นที่ตอนเพิ่งโหลด = ถามใหม่เร็ว ๆ
  }

  /* ---------- 📷 สแกน QR ที่เครื่อง ในกล่องซ่อมเสร็จ (27 พ.ย. 2026 หน้างาน: "ยืนยันการซ่อมของช่าง ไม่มีกล้องให้กดสแกน") ----------
   * เดิมต้องออกไปส่องด้วยแอปกล้องของมือถือ → หน้าเครื่อง → เลือก "✅ ปิดงานซ่อม" · ตอนนี้กดในกล่องได้เลย
   * http ใช้กล้องสดไม่ได้ → <input capture> ถ่ายรูปแล้วถอดด้วย jsQR (ท่าเดียวกับ askCode ใน ui.js) · หน้าไหนไม่มี jsQR = โหลดเอง
   * QR = ลิงก์ /automation?m=<เครื่อง>&k=<กุญแจ> → เครื่องต้องตรงกับใบ · เก็บที่ sessionStorage lsa_qr ที่เดียวกับทางสแกนหน้าเครื่อง
   * server ยังเทียบกุญแจกับเครื่องนั้นเองตอนกดยืนยัน (ฝั่งหน้าเว็บแค่บอกเร็ว ๆ) */
  let jsqrP = null;
  const needJsQR = () => typeof jsQR !== "undefined" ? Promise.resolve() : (jsqrP = jsqrP || new Promise((ok, no) => {
    const s = document.createElement("script"); s.src = "/jsQR.min.js";
    s.onload = ok; s.onerror = () => { jsqrP = null; no(new Error("โหลดตัวอ่าน QR ไม่ได้ — ลองใหม่")); };
    document.head.appendChild(s);
  }));
  const decodeQr = (file) => new Promise((resolve) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    im.onload = () => {
      URL.revokeObjectURL(url);
      const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
      const long = Math.max(im.naturalWidth, im.naturalHeight) || 1;
      for (const px of [1400, 900, 2000, 600]) {        // jsQR ไวต่อขนาดภาพ — ไล่หลายขนาด
        const sc = Math.min(1, px / long);
        cv.width = Math.max(1, Math.round(im.naturalWidth * sc)); cv.height = Math.max(1, Math.round(im.naturalHeight * sc));
        cx.drawImage(im, 0, 0, cv.width, cv.height);
        let hit = null;
        try { const d = cx.getImageData(0, 0, cv.width, cv.height); hit = jsQR(d.data, d.width, d.height); } catch {}
        if (hit && hit.data) return resolve(hit.data);
      }
      resolve(null);
    };
    im.src = url;
  });
  /* กด "ซ่อมเสร็จ" = เปิดกล้องเลย (27 พ.ย. 2026 หน้างาน: "เอาเมื่อกดแล้วเด้ง ไม่ต้องทำ icon")
   * ⚠ ต้องเรียกในตัวจัดการคลิกตรง ๆ (ไม่ผ่าน await/setTimeout) — เบราว์เซอร์เปิดกล้อง/เลือกไฟล์ให้เฉพาะตอนมีคนแตะจริง
   * ใบไม่ต้องสแกน / สแกนแล้ว = ไม่เปิด · ปิดกล้องไปเฉย ๆ = แตะแถบเหลืองเพื่อสแกนใหม่ */
  function camNow(id) {
    const a = (D.fixing || []).find((x) => x.id === +id);
    if (!a || !a.scan || qrFor(a)) return;
    if (liveCam()) return openLive(a);
    const inp = ov && ov.querySelector(`[data-cam="${a.id}"]`);
    if (inp) { try { inp.click(); } catch {} }
  }
  // ตรวจข้อความใน QR กับใบ — คืนข้อความผิดพลาด ("" = ผ่าน แล้วจำกุญแจไว้ใน lsa_qr)
  function takeQr(a, raw) {
    let m = "", k = "";
    if (raw) { try { const u = new URL(raw, location.origin); m = u.searchParams.get("m") || ""; k = u.searchParams.get("k") || ""; } catch {} }
    if (!raw) return "อ่าน QR ในรูปไม่ออก — ถ่ายใหม่ให้ QR อยู่กลางภาพ ชัด ๆ ไม่เอียง";
    if (!k) return "QR นี้ไม่ใช่ QR หน้าเครื่อง";
    if (m && m !== a.machine) return "QR นี้เป็นของเครื่องอื่น — สแกน QR ที่เครื่องที่ซ่อม";
    try { sessionStorage.setItem("lsa_qr", JSON.stringify({ m: a.machine, k, at: Date.now() })); } catch { return "เบราว์เซอร์ไม่ให้จำ QR — ปิดโหมดส่วนตัวแล้วลองใหม่"; }
    return "";
  }
  async function onCam(ev) {
    const inp = ev.target;
    if (!inp.matches || !inp.matches("[data-cam]") || !form) return;
    const file = inp.files && inp.files[0];
    const a = (D.fixing || []).find((x) => x.id === +inp.dataset.cam);
    if (!file || !a) return;
    form.scanning = true; form.err = ""; draw(true);
    let msg = "";
    try {
      await needJsQR();
      msg = takeQr(a, await decodeQr(file));
    } catch (e) { msg = e.message; }
    if (form) { form.scanning = false; form.err = msg; }
    draw(true);
  }

  /* ---------- กล้องสดในหน้าเว็บ (27 พ.ย. 2026 หน้างาน: "ตอนกด ซ่อมเสร็จ ให้เปิดกล้องสแกน ไม่ต้องใส่ไฟล์อะไรทั้งนั้น") ----------
   * ส่องกล้องค้างไว้ อ่าน QR เองทุกเฟรม ไม่ต้องกดถ่าย/ไม่ต้องเลือกรูป · เจอ QR เครื่องถูก = ปิดกล้อง ✔ ทันที · เครื่องผิด = บอกแล้วส่องต่อ
   * ⚠ เบราว์เซอร์ให้ใช้กล้องสด (getUserMedia) เฉพาะ https / localhost — เว็บตอนนี้เป็น http จึงตกไปทางถ่ายรูป (<input capture>) เหมือนเดิม
   *   ดู docs/https-camera.md · เปิดกล้องไม่ได้ (ไม่อนุญาต/ไม่มีกล้อง) = กลับไปทางถ่ายรูปในรอบนั้นเอง */
  let liveFail = false, live = null;
  const liveCam = () => !liveFail && !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  function stopLive() {
    if (!live) return;
    cancelAnimationFrame(live.raf); clearTimeout(live.msgT);
    try { live.stream && live.stream.getTracks().forEach((t) => t.stop()); } catch {}
    live.box.remove(); live = null;
  }
  async function openLive(a, cb) {
    stopLive();
    const box = document.createElement("div");
    box.className = "lsa-cam"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "สแกน QR ที่เครื่อง");
    box.innerHTML = `<video playsinline muted autoplay></video><div class="lsa-cam-frame" aria-hidden="true"></div>
      <div class="lsa-cam-top"><b>📷 ส่องที่ QR ของเครื่อง</b><span>${esc(a.name || a.machine)}</span></div>
      <div class="lsa-cam-msg" aria-live="polite">กำลังเปิดกล้อง…</div>
      <button type="button" class="lsa-cam-x" aria-label="ปิดกล้อง">✕ ปิดกล้อง</button>`;
    document.body.appendChild(box);
    live = { box, a, cb, raf: 0, stream: null, msgT: 0, last: "" };
    const me = live, msg = box.querySelector(".lsa-cam-msg"), vid = box.querySelector("video");
    box.querySelector(".lsa-cam-x").onclick = () => { stopLive(); if (cb) cb(null); else draw(true); };
    try {
      const [stream] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }),
        needJsQR(),
      ]);
      if (live !== me) { stream.getTracks().forEach((t) => t.stop()); return; }
      me.stream = stream; vid.srcObject = stream;
      await vid.play().catch(() => {});
      msg.textContent = "ให้ QR อยู่ในกรอบ — อ่านเองอัตโนมัติ";
    } catch (e) {
      stopLive(); liveFail = true;                     // รอบนี้ใช้ทางถ่ายรูปแทน
      if (cb) { cb("เปิดกล้องไม่ได้ — กด ซ่อมเสร็จ อีกครั้งเพื่อถ่ายรูป QR แทน"); return; }
      if (form) form.err = "เปิดกล้องไม่ได้ — แตะแถบเหลืองเพื่อถ่ายรูป QR แทน";
      draw(true); return;
    }
    const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
    let n = 0;
    const tick = () => {
      if (live !== me) return;
      me.raf = requestAnimationFrame(tick);
      if (++n % 3 || vid.readyState < 2 || !vid.videoWidth) return;   // อ่านทุก 3 เฟรม — มือถือรุ่นเก่าไม่ร้อน
      const sc = Math.min(1, 720 / Math.max(vid.videoWidth, vid.videoHeight));
      cv.width = Math.round(vid.videoWidth * sc); cv.height = Math.round(vid.videoHeight * sc);
      cx.drawImage(vid, 0, 0, cv.width, cv.height);
      let hit = null;
      try { const d = cx.getImageData(0, 0, cv.width, cv.height); hit = jsQR(d.data, d.width, d.height, { inversionAttempts: "dontInvert" }); } catch {}
      if (!hit || !hit.data) return;
      const err = takeQr(a, hit.data);
      if (!err) {
        try { navigator.vibrate && navigator.vibrate(80); } catch {}
        stopLive(); if (cb) { cb(""); return; } if (form) form.err = ""; draw(true); return;
      }
      if (hit.data !== me.last) {                       // QR ผิดตัวเดิมซ้ำ ๆ ไม่ต้องกระพริบข้อความ
        me.last = hit.data; msg.textContent = "⚠ " + err; msg.classList.add("bad");
        clearTimeout(me.msgT); me.msgT = setTimeout(() => { me.last = ""; msg.classList.remove("bad"); msg.textContent = "ให้ QR อยู่ในกรอบ — อ่านเองอัตโนมัติ"; }, 2500);
      }
    };
    tick();
  }

  /* ---------- actions ---------- */
  let lookT = 0, lookSeq = 0;
  function lookup(no) {
    clearTimeout(lookT);
    const who = ov.querySelector("[data-who]"), ok = ov.querySelector("[data-ok-accept]");
    form.name = ""; form.bad = "";
    const paint = () => { if (!who) return; who.className = "lsa-who " + (form.name ? "ok" : form.bad ? "bad" : ""); who.textContent = form.name ? "👤 " + form.name : form.bad || "ใส่เลขแล้วชื่อจะขึ้นตรงนี้"; if (ok) ok.disabled = !form.name; };
    if (!no) return paint();
    if (!/^\d{3,10}$/.test(no)) { form.bad = "ใส่เป็นตัวเลข"; return paint(); }
    if (who) { who.className = "lsa-who"; who.textContent = "กำลังหา…"; }
    if (ok) ok.disabled = true;
    const my = ++lookSeq, f = form;
    lookT = setTimeout(async () => {
      try { const r = await call("/api/linestop/emp?no=" + encodeURIComponent(no)); if (my !== lookSeq || form !== f) return; f.name = r.name || ""; f.bad = r.name ? "" : "ไม่พบเลขนี้ในระบบ"; }
      catch (e) { if (my === lookSeq) f.bad = e.message; }
      paint();
    }, 250);
  }
  function onInput(ev) {
    if (!form) return;
    if (ev.target.matches("[data-no]")) { form.no = ev.target.value.trim(); lookup(form.no); }
    if (ev.target.matches("[data-fno]")) form.no = ev.target.value.trim();
    if (ev.target.matches("[data-fix]")) {
      form.fix = ev.target.value;
      ov.querySelectorAll("[data-chip]").forEach((b) => b.classList.toggle("on", splitFix(form.fix).includes(D.fixes[+b.dataset.chip])));
    }
  }
  async function onClick(ev) {
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.matches("[data-snooze]")) { manual = false; snoozeTil = D.wait.some((a) => !isMine("L" + a.id)) ? Date.now() + SNOOZE : 0; form = null; ov.hidden = true; draw(); if (D.wait.length) setTimeout(() => draw(true), SNOOZE + 200); return; }
    if (b.matches("[data-cancel]")) { form = null; draw(true); return; }
    if (b.dataset.accept) { form = { kind: "accept", id: +b.dataset.accept, no: ls.get("lsa_no"), name: "", bad: "" }; draw(true); if (form.no) lookup(form.no); return; }
    if (b.dataset.finish) { form = { kind: "finish", id: +b.dataset.finish, fix: fixOf(+b.dataset.finish), no: ls.get("lsa_no") }; draw(true); camNow(form.id); return; }
    if (b.dataset.live) { const a = (D.fixing || []).find((x) => x.id === +b.dataset.live); if (a) openLive(a); return; }
    if (b.dataset.chip != null && form) {
      const t = D.fixes[+b.dataset.chip], now = splitFix(form.fix), i = now.indexOf(t);
      if (i >= 0) now.splice(i, 1); else now.push(t);
      form.fix = now.join("; ");
      const ta = ov.querySelector("[data-fix]"); if (ta) ta.value = form.fix;
      b.classList.toggle("on", i < 0);
      return;
    }
    const err = (m) => { const e = ov.querySelector("[data-err]"); if (form) form.err = m; if (e) e.textContent = m; };
    if (b.dataset.okAccept && form && form.name) {
      form.busy = true; b.disabled = true; b.textContent = "กำลังบันทึก…";
      try {
        const r = await call(`/api/linestop/entry/${form.id}/accept`, { no: form.no });
        if (!r.ok) { form.busy = false; b.disabled = false; b.textContent = "✔ ตกลง รับงาน"; err(r.error || "รับงานไม่สำเร็จ"); if (/ไปแล้ว/.test(r.error || "")) { form = null; poll(); } return; }
        ls.set("lsa_no", form.no);
        form = null; poll();
      } catch (e) { form.busy = false; b.disabled = false; b.textContent = "✔ ตกลง รับงาน"; err(e.message); }
      return;
    }
    if (b.dataset.okFinish && form) {
      if (!splitFix(form.fix).length) return err("ใส่การแก้ปัญหาก่อน (แตะเลือกหรือพิมพ์)");
      { const it = (D.fixing || []).find((x) => x.id === form.id); if (it && it.scan && !qrFor(it)) { err("สแกน QR ที่เครื่องก่อน"); camNow(form.id); return; } }
      form.busy = true; b.disabled = true; b.textContent = "กำลังบันทึก…";
      try {
        const it = (D.fixing || []).find((x) => x.id === form.id);
        const r = await call(`/api/linestop/entry/${form.id}/finish`, { fix: form.fix, no: form.no || "", qrToken: qrFor(it) });
        if (!r.ok) { form.busy = false; b.disabled = false; b.textContent = "✅ ยืนยัน ซ่อมเสร็จ"; err(r.error || "บันทึกไม่สำเร็จ"); return; }
        if (qrFor(it)) { try { sessionStorage.removeItem("lsa_qr"); } catch {} }
        form = null; poll();
      } catch (e) { form.busy = false; b.disabled = false; b.textContent = "✅ ยืนยัน ซ่อมเสร็จ"; err(e.message); }
    }
  }
  // ให้หน้าอื่นสั่งเปิดกล่องได้ (หน้า Line Stop: แถว "รอช่าง" / "กำลังซ่อม")
  window.lsAlertOpen = (id, kind) => {
    snoozeTil = 0; manual = true;
    if (id) form = kind === "finish" ? { kind: "finish", id: +id, fix: fixOf(+id), no: ls.get("lsa_no") } : { kind: "accept", id: +id, no: ls.get("lsa_no"), name: "", bad: "" };
    if (!ov) return poll();
    draw(true);
    if (form && form.kind === "accept" && form.no) lookup(form.no);
    if (form && form.kind === "finish") camNow(form.id);   // จากปุ่ม "ซ่อมเสร็จ" ของหน้า Line Stop = เปิดกล้องเลยเหมือนกัน
  };
  window.lsAlertRefresh = () => poll();
  /* ให้หน้าอื่นใช้กล้องสแกน QR หน้าเครื่องได้ (27 พ.ย. 2026 — หน้าต่างของหน้า Line Stop: กด ✅ ซ่อมเสร็จ = เปิดกล้องเลย ไม่ต้องกรอกซ้ำในกล่อง Pop up)
   * scan({machine,name}, cb) — ⚠ ต้องเรียกในตัวจัดการคลิกตรง ๆ (ทางถ่ายรูปต้องมีคนแตะจริง)
   *   cb("") = ผ่าน (กุญแจอยู่ใน lsa_qr แล้ว) · cb("ข้อความ") = ไม่ผ่าน · cb(null) = ปิดกล้องเอง
   * token(machine) = กุญแจที่สแกนไว้ของเครื่องนั้น (30 นาที) ส่งในช่อง qrToken */
  let extInp = null, extCb = null, extA = null;
  window.lsQr = {
    token: (machine) => qrFor({ machine }),
    scan(a, cb) {
      if (liveCam()) { openLive(a, cb); return; }
      if (!extInp) {
        extInp = document.createElement("input");
        extInp.type = "file"; extInp.accept = "image/*"; extInp.setAttribute("capture", "environment"); extInp.hidden = true;
        document.body.appendChild(extInp);
        extInp.addEventListener("change", async () => {
          const f = extInp.files && extInp.files[0], c = extCb, aa = extA;
          extInp.value = "";
          if (!f || !c) return;
          let msg = "";
          try { await needJsQR(); msg = takeQr(aa, await decodeQr(f)); } catch (e) { msg = e.message; }
          c(msg);
        });
      }
      extCb = cb; extA = a;
      extInp.click();
    },
  };
  // มาจากการสแกน QR → "✅ ปิดงานซ่อม" (/linestop?zone=SIS&close=<id>) = เปิดกล่องซ่อมเสร็จของใบนั้นเลย
  const closeId = +new URLSearchParams(location.search).get("close") || 0;
  if (closeId) setTimeout(() => window.lsAlertOpen(closeId, "finish"), 1200);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(poll, 800)); else setTimeout(poll, 800);
})();
