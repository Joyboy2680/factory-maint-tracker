/* ===== สถานะเครื่อง IoT (27 ต.ค. 2026) =====
 * ถาม /api/iot ครั้งเดียวต่อการวาด (สถานะตอนนี้ + ช่วงสถานะทั้งวันกะของทุกเครื่องในพื้นที่) — server = iot.js ที่ราก
 * บอร์ดส่งไฟเปลี่ยน → server ส่ง SSE type "iot" (ไม่ใช่ "update") → หน้านี้ถามใหม่ · ดูวันนี้ = ถามซ้ำทุก 60 วิด้วย (แถบเวลายืดตามเวลาจริง)
 * ⚠ หน้านี้ไม่ต้องล็อกอิน (ดูอย่างเดียว แบบ OEE Dashboard) · ดู docs/iot.md */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const QS = new URLSearchParams(location.search);
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDay = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const SHIFT_H = 7;
const shiftToday = () => ymd(new Date(Date.now() - SHIFT_H * 3600e3));
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const thDate = (s) => { const [, m, d] = s.split("-").map(Number); return `${d} ${TH_MON[m - 1]}`; };
const parseTs = (s) => new Date(String(s).replace(" ", "T")).getTime();
const hm = (s) => String(s).slice(11, 16);
const ORDER = ["run", "idle", "alarm", "off", "lost"];

/* วินาที → "1 ชม. 20 นาที" (แยกคำไทยเป็นท่อน ให้ตัวแปลอังกฤษจับทีละคำได้) */
function dur(sec) {
  sec = Math.max(0, Math.round(sec));
  if (!sec) return "0 นาที";
  if (sec < 60) return "< 1 นาที";
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} นาที`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h >= 24) return `${Math.floor(h / 24)} วัน ${h % 24} ชม.`;
  return r ? `${h} ชม. ${r} นาที` : `${h} ชม.`;
}
const clock = (sec) => { const t = (SHIFT_H * 3600 + sec) % 86400; return `${pad(Math.floor(t / 3600))}:${pad(Math.floor(t / 60) % 60)}`; };

let ZONE = QS.get("zone") || lsGet("io_zone") || "", DAY = "", D = null, RUN = 0, loadT = 0;

async function api(url) {
  let r;
  try { r = await fetch(url); } catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณแล้วลองใหม่"); }
  let j;
  try { j = await r.json(); } catch { throw new Error(`เซิร์ฟเวอร์ตอบผิดรูปแบบ (${r.status})`); }
  if (!r.ok || (j && j.error)) throw new Error((j && j.error) || `ผิดพลาด (${r.status})`);
  return j;
}

async function load() {
  const my = ++RUN;
  try {
    const q = new URLSearchParams({ ...(ZONE ? { zone: ZONE } : {}), ...(DAY ? { day: DAY } : {}) });
    const j = await api("/api/iot?" + q.toString());
    if (my !== RUN) return;
    D = j;
    if (j.zone) { ZONE = j.zone; lsSet("io_zone", ZONE); }
    if (!DAY || DAY > j.today) DAY = j.day;
    draw();
  } catch (e) {
    if (my !== RUN) return;
    $("ioStatus").innerHTML = `<div class="ob-err">โหลดข้อมูลไม่ได้: ${esc(e.message)}</div>`;
  }
}
// SSE ยิงหลายเครื่องติดกันได้ — รวบเป็นครั้งเดียว
const loadSoon = () => { clearTimeout(loadT); loadT = setTimeout(load, 700); };

/* ---------- วาด ---------- */
function drawHead() {
  const zs = D.zones || [];
  $("ioZones").hidden = zs.length < 2;
  $("ioZones").innerHTML = zs.map((z) => `<button type="button" class="ob-chip${z.code === D.zone ? " on" : ""}" data-z="${esc(z.code)}">${esc(z.name)} <small>${z.n}</small></button>`).join("");
  $("ioZones").querySelectorAll("[data-z]").forEach((b) => { b.onclick = () => { ZONE = b.dataset.z; lsSet("io_zone", ZONE); load(); }; });
  const t = D.today;
  $("ioChips").innerHTML = [["วันนี้", t], ["เมื่อวาน", addDay(t, -1)]]
    .map(([l, d]) => `<button type="button" class="ob-chip${DAY === d ? " on" : ""}" data-d="${d}">${l}</button>`).join("");
  $("ioChips").querySelectorAll("[data-d]").forEach((b) => { b.onclick = () => setDay(b.dataset.d); });
  $("ioDay").value = DAY; $("ioDay").max = t;
  $("ioNext").disabled = DAY >= t;
  const z = encodeURIComponent(D.zone || "AUTOMATION");
  $("ioLs").href = `/linestop?zone=${z}`;
  $("obHome").href = `/?zone=${z}`;
  if (window.I18N && I18N.href) { ["ioLs", "obHome", "obLs"].forEach((id) => { $(id).href = I18N.href($(id).href); }); }
}

function draw() {
  drawHead();
  $("ioLegend").innerHTML = ORDER.map((k) => `<span><i class="io-sw ${k}"></i>${esc(D.states[k])}</span>`).join("");
  if (D.off) {
    $("ioStatus").innerHTML = `<div class="ob-err">IoT ปิดอยู่ — เซิร์ฟเวอร์เปิดไฟล์ db/iot.db ไม่ได้</div>`;
    $("ioGrid").innerHTML = ""; return;
  }
  const ms = D.machines || [];
  if (!ms.length) {
    $("ioStatus").innerHTML = "";
    $("ioLegend").innerHTML = "";
    $("ioGrid").innerHTML = `<div class="io-empty">
      <h2>ยังไม่มีบอร์ดส่งข้อมูลเข้ามา</h2>
      <div>หน้านี้จะโชว์เครื่องเองทันทีที่บอร์ดตัวแรกติดต่อเข้ามา — ไม่ต้องตั้งค่าในเว็บ</div>
      <ol>
        <li>ต่อโมดูล optocoupler เข้ากับไฟทาวเวอร์ เขียว / เหลือง / แดง ของเครื่อง</li>
        <li>แก้ <code>MACHINE_CODE</code> ในโปรแกรม <code>esp32/machine_lamp</code> เป็นรหัสเครื่องนั้น แล้วลงโปรแกรมใส่บอร์ด</li>
        <li>วิธีต่อสายและลงโปรแกรม: <code>esp32/README.md</code> หัวข้อ "บอร์ดอ่านไฟทาวเวอร์"</li>
      </ol></div>`;
    return;
  }
  const live = DAY === D.today;
  const nowSec = live ? (parseTs(D.now) - parseTs(`${DAY} ${pad(SHIFT_H)}:00:00`)) / 1000 : 86400;
  const st = [];
  if (live) {
    const on = ms.filter((m) => m.online).length;
    st.push(`<span class="io-pill">บอร์ดออนไลน์ <b>${on}/${ms.length}</b></span>`);
    ORDER.forEach((k) => { const n = ms.filter((m) => m.state === k).length; if (n) st.push(`<span class="io-pill"><i class="io-sw ${k}"></i>${esc(D.states[k])} <b>${n}</b></span>`); });
    st.push(`<span>อัปเดต <b>${esc(String(D.now).slice(11))}</b></span>`);
  } else st.push(`<span>วันที่ <b>${thDate(DAY)}</b> 07:00 → ${thDate(addDay(DAY, 1))} 06:59</span>`);
  $("ioStatus").innerHTML = st.join("");
  $("ioGrid").innerHTML = ms.map((m) => card(m, live, nowSec)).join("");
  $("ioGrid").querySelectorAll(".io-bar").forEach(bindBar);
}

function tower(lamps) {
  const v = String(lamps || "000");
  const one = (c, i) => { const x = +v[i] || 0; return `<i class="io-lamp ${c}${x ? " on" : ""}${x === 2 ? " blink" : ""}"></i>`; };
  return `<div class="io-tower" title="ไฟที่บอร์ดเห็น (กระพริบ = กระพริบจริง)">${one("r", 2)}${one("y", 1)}${one("g", 0)}</div>`;
}

function card(m, live, nowSec) {
  const known = ORDER.reduce((s, k) => s + (m.dur[k] || 0), 0);
  const pct = (k) => (known ? Math.round((m.dur[k] || 0) * 100 / known) : 0);
  let head;
  if (live) {
    const since = parseTs(m.since), sameDay = String(m.since).slice(0, 10) === ymd(new Date(parseTs(D.now)));
    const at = sameDay ? hm(m.since) : `${thDate(String(m.since).slice(0, 10))} ${hm(m.since)}`;
    head = `<div class="io-now"><span class="io-state"><i class="io-sw ${m.state}"></i>${esc(m.label)}</span>
      <span class="io-since">ตั้งแต่ <b>${at}</b> · ${dur((parseTs(D.now) - since) / 1000)}</span></div>`;
  } else {
    head = `<div class="io-now"><span class="io-state"><i class="io-sw run"></i>${esc(D.states.run)} ${pct("run")}%</span>
      <span class="io-since">${known ? `ของเวลาที่มีข้อมูล ${dur(known)}` : "ไม่มีข้อมูลวันนั้น"}</span></div>`;
  }
  const segs = m.segs.map(([a, z, s]) => `<i class="io-seg ${s}" style="left:${(a / 864).toFixed(3)}%;width:${((z - a) / 864).toFixed(3)}%"></i>`).join("");
  const mk = live ? `<i class="io-nowmk" style="left:${Math.min(100, nowSec / 864).toFixed(3)}%"></i>` : "";
  const ticks = [0, 4, 8, 12, 16, 20, 24].map((h) => `<span style="left:${(h / 24 * 100).toFixed(2)}%">${pad((SHIFT_H + h) % 24)}</span>`).join("");
  const ds = ORDER.filter((k) => k === "run" || m.dur[k]).map((k) => `<div class="io-d"><small><i class="io-sw ${k}"></i>${esc(D.states[k])}</small><b>${dur(m.dur[k] || 0)}</b><i>${pct(k)}%</i></div>`).join("");
  let board = "";
  if (live) {
    if (m.online) board = `<span>📶 ${m.rssi == null ? "–" : m.rssi + " dBm"}</span><span>ติดต่อล่าสุด ${esc(hm(m.seenAt))}</span>${m.fw ? `<span>${esc(m.fw)}</span>` : ""}`;
    else if (m.state === "lost") board = `<span class="warn">⚠️ บอร์ดขาดการติดต่อ — เช็คไฟเลี้ยงบอร์ด / WiFi</span>`;
    else board = `<span>รอบอร์ดติดต่อเข้ามา (เซิร์ฟเวอร์เพิ่งเปิด)</span>`;
  }
  return `<article class="io-card st-${live ? m.state : "none"}">
    <div class="io-top"><div class="io-name"><b>${esc(m.name)}</b><small>${esc(m.code)}</small></div>${live ? tower(m.lamps) : ""}</div>
    ${head}
    <div><div class="io-bar" data-c="${esc(m.code)}" title="แตะแถบเพื่อดูช่วงเวลา">${segs}${mk}</div><div class="io-ticks">${ticks}</div></div>
    <div class="io-tip" data-tip="${esc(m.code)}"></div>
    <div class="io-dur">${ds}</div>
    ${board ? `<div class="io-board">${board}</div>` : ""}
  </article>`;
}

/* แตะ/ชี้แถบเวลา = บอกช่วงนั้น (มือถือไม่มี hover — ใช้แตะ) */
function bindBar(bar) {
  const m = D.machines.find((x) => x.code === bar.dataset.c);
  const tip = bar.parentElement.parentElement.querySelector(".io-tip");
  const show = (ev) => {
    const r = bar.getBoundingClientRect(), sec = ((ev.clientX - r.left) / r.width) * 86400;
    const s = m.segs.find(([a, z]) => sec >= a && sec < z);
    tip.textContent = s ? `${clock(s[0])}–${clock(s[1])} · ${D.states[s[2]]} · ${dur(s[1] - s[0])}` : `${clock(Math.max(0, sec))} · ไม่มีข้อมูล`;
  };
  bar.addEventListener("mousemove", show);
  bar.addEventListener("click", show);
}

/* ---------- วันที่ ---------- */
function setDay(d) {
  const t = D ? D.today : shiftToday();
  if (!d || d > t) d = t;
  DAY = d; load();
}

function initTheme() {
  const apply = (dark) => {
    document.body.classList.toggle("dark", dark);
    document.documentElement.classList.remove("ob-dark-pre");
    $("obTheme").textContent = dark ? "☀️" : "🌙";
  };
  const saved = lsGet("dcm_theme");
  apply(saved ? saved === "dark" : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches));
  $("obTheme").onclick = () => { const d = !document.body.classList.contains("dark"); apply(d); lsSet("dcm_theme", d ? "dark" : "light"); };
}

function boot() {
  initTheme();
  DAY = /^\d{4}-\d\d-\d\d$/.test(QS.get("day") || "") ? QS.get("day") : "";
  $("ioDay").onchange = () => setDay($("ioDay").value);
  $("ioPrev").onclick = () => setDay(addDay(DAY || shiftToday(), -1));
  $("ioNext").onclick = () => setDay(addDay(DAY || shiftToday(), 1));
  load();
  // ดูวันนี้: ถามซ้ำทุก 60 วิ (เวลา "ตั้งแต่" + แถบเวลา) · ข้ามวันกะ 07:00 แล้วเลื่อนไปวันใหม่เอง
  let lastToday = shiftToday();
  setInterval(() => {
    const t = shiftToday();
    if (t !== lastToday) { if (DAY === lastToday) DAY = t; lastToday = t; }
    if (!D || DAY === D.today || DAY === t) load();
  }, 60e3);
  try {
    const es = new EventSource("/api/events?name=-&ip=iot");
    es.onmessage = (ev) => {
      let d; try { d = JSON.parse(ev.data); } catch { return; }
      if (d.type === "connected") { if (typeof checkAppVersion === "function") checkAppVersion(d.ver); return; }
      if (d.type === "iot" && D && DAY === D.today) loadSoon();
    };
  } catch {}
}
boot();
