/* ===== OEE Dashboard ของ AUTOMATION (14 ต.ค. 2026) =====
 * ถาม server ครั้งเดียวต่อช่วงวันที่ (/api/oee-board — ตัวเลขสรุปไม่กี่ KB) แล้ววาดทั้งหน้าจากก้อนนั้น
 * สูตร = ชีต IEE Daily Report 2026 - Summary (ดูหัว oee_board.js) · OEE = Useful ÷ Schedule · TEEP = Useful ÷ Total
 * ⚠ หน้านี้ไม่ต้องล็อกอิน (ดูอย่างเดียว) — แก้ CT ต้องใส่รหัสแอดมิน (server ตรวจ) */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const QS = new URLSearchParams(location.search);
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDay = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return ymd(d); };
const dayDiff = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);
const SHIFT_H = 7;
const shiftToday = () => ymd(new Date(Date.now() - SHIFT_H * 3600e3));
const TARGET = 85;                     // OEE ระดับโลก — เส้นประในกราฟ + ขีดบนวงแหวน
const MAX_DAYS = 93;
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const thDate = (s, yr) => { const [y, m, d] = s.split("-").map(Number); return `${d} ${TH_MON[m - 1]}${yr ? " " + String(y + 543).slice(2) : ""}`; };
const n0 = (v) => (v == null ? "–" : Math.round(v).toLocaleString("en-US"));
const n1 = (v) => (v == null ? "–" : (+v).toLocaleString("en-US", { maximumFractionDigits: 1 }));
const pct = (v) => (v == null ? "–" : (+v).toFixed(1) + "%");
const hrs = (m) => (m == null ? "–" : m < 60 ? Math.round(m) + " นาที" : (m / 60).toLocaleString("en-US", { maximumFractionDigits: m < 600 ? 1 : 0 }) + " ชม.");
const band = (v) => (v == null ? "band-none" : v >= TARGET ? "band-good" : v >= 65 ? "band-mid" : "band-bad");
const lc = (code) => `var(--l-${code})`;

/* ส่วนของเวลา — สีเดียวกับประเภทหยุดของ Line Stop */
const SEG = [
  { k: "useful", t: "ได้งานจริง (Useful)" },
  { k: "nq", t: "ของเสีย (Non Quality)" },
  { k: "bd", t: "เครื่องเสีย (Break Down)" },
  { k: "co", t: "เปลี่ยนรุ่น (Change Over)" },
  { k: "wait", t: "รอวัตถุดิบ (Wait Material)" },
  { k: "unkRec", t: "ไม่ทราบ (ระบุแล้ว)" },
  { k: "unkOpen", t: "ยังไม่ระบุสาเหตุ" },
];
const OUTSIDE = [{ k: "plan", t: "หยุดตามแผน (Plan stop)" }, { k: "noload", t: "ไม่มีงาน (No load)" }];

let FROM = "", TO = "", PRESET = "today", SEL = lsGet("ob_sel") || "", D = null, RUN = 0, timer = 0, scanTimer = 0;

async function api(url, opts) {
  let r;
  try { r = await fetch(url, opts); } catch { throw new Error("ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณแล้วลองใหม่"); }
  let j;
  try { j = await r.json(); } catch { throw new Error(`เซิร์ฟเวอร์ตอบผิดรูปแบบ (${r.status})`); }
  if (!r.ok || (j && j.ok === false)) throw new Error((j && j.error) || `ผิดพลาด (${r.status})`);
  return j;
}

/* ---------- ช่วงวันที่ ---------- */
const PRESETS = [
  ["today", "วันนี้"], ["yday", "เมื่อวาน"], ["d7", "7 วัน"], ["month", "เดือนนี้"], ["pmonth", "เดือนก่อน"],
];
function presetRange(p) {
  const t = shiftToday();
  if (p === "yday") return [addDay(t, -1), addDay(t, -1)];
  if (p === "d7") return [addDay(t, -6), t];
  if (p === "month") return [t.slice(0, 8) + "01", t];
  if (p === "pmonth") { const f = addDay(t.slice(0, 8) + "01", -1); return [f.slice(0, 8) + "01", f]; }
  return [t, t];
}
function drawChips() {
  $("obChips").innerHTML = PRESETS.map(([k, t]) => `<button type="button" class="ob-chip${PRESET === k ? " on" : ""}" data-p="${k}">${t}</button>`).join("");
  $("obChips").querySelectorAll("[data-p]").forEach((b) => { b.onclick = () => setPreset(b.dataset.p); });
}
function setPreset(p) {
  PRESET = p; lsSet("ob_preset", p);
  [FROM, TO] = presetRange(p);
  syncRange(); load();
}
function setRange(f, t) {
  const today = shiftToday();
  if (f > t) [f, t] = [t, f];
  if (t > today) t = today;
  if (f > t) f = t;
  if (dayDiff(f, t) >= MAX_DAYS) f = addDay(t, -(MAX_DAYS - 1));
  FROM = f; TO = t;
  PRESET = (PRESETS.find(([k]) => { const [a, b] = presetRange(k); return a === f && b === t; }) || ["custom"])[0];
  lsSet("ob_preset", PRESET); lsSet("ob_range", f + "|" + t);
  syncRange(); load();
}
function syncRange() {
  drawChips();
  $("obFrom").value = FROM; $("obTo").value = TO;
  $("obFrom").max = $("obTo").max = shiftToday();
  $("obNext").disabled = TO >= shiftToday();
}
const rangeText = () => (FROM === TO ? thDate(FROM, true) + (FROM === shiftToday() ? " (วันนี้)" : "") : `${thDate(FROM)} – ${thDate(TO, true)} · ${dayDiff(FROM, TO) + 1} วัน`);

/* ---------- โหลด ---------- */
async function load() {
  const my = ++RUN;
  clearTimeout(scanTimer);
  $("obMain").setAttribute("aria-busy", "true");
  try {
    const d = await api(`/api/oee-board?from=${FROM}&to=${TO}`);
    if (my !== RUN) return;                       // เปลี่ยนช่วงระหว่างรอ — ทิ้งผลเก่า
    D = d;
    if (SEL && !D.lines.some((l) => l.code === SEL)) SEL = "";
    render();
    if (d.scanning) scanTimer = setTimeout(load, 15000);   // Automation 1 ยังอ่าน log อยู่ — ถามใหม่จนครบ
  } catch (e) {
    if (my !== RUN) return;
    $("obStatus").innerHTML = `<div class="ob-err">โหลดข้อมูลไม่ได้: ${esc(e.message)}</div>`;
  } finally { if (my === RUN) $("obMain").removeAttribute("aria-busy"); }
}

/* ---------- วาด ---------- */
function ring(v, size) {
  const r = 42, C = 2 * Math.PI * r, val = v == null ? 0 : Math.max(0, Math.min(100, v));
  return `<div class="ob-ring ${band(v)}"${size ? ` style="width:${size}px;height:${size}px"` : ""}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle class="trk" cx="50" cy="50" r="${r}" stroke-width="9"/>
      <circle class="val" cx="50" cy="50" r="${r}" stroke-width="9" stroke-dasharray="${(val / 100) * C} ${C}"/>
      <circle class="tgt" cx="50" cy="50" r="${r + 7}" fill="none" stroke-dasharray="1.4 ${2 * Math.PI * (r + 7)}" stroke-dashoffset="${-(TARGET / 100) * 2 * Math.PI * (r + 7)}"/>
    </svg>
    <div class="ob-ring-t"><b>${v == null ? "–" : (+v).toFixed(1) + '<span style="font-size:.5em">%</span>'}</b><small>OEE</small></div></div>`;
}
/* แถบเวลา — base = ตัวหาร (Schedule หรือ Total) · parts = รายการ {k, v} */
function bar(parts, base, tall) {
  if (!(base > 0)) return `<div class="ob-bar${tall ? " tall" : ""}"></div>`;
  return `<div class="ob-bar${tall ? " tall" : ""}">${parts.filter((p) => p.v > 0).map((p) =>
    `<i class="seg-${p.k}" style="width:${(p.v / base) * 100}%" title="${esc(p.t)} ${n1(p.v)} นาที (${((p.v / base) * 100).toFixed(1)}%)"></i>`).join("")}</div>`;
}
const schedParts = (s) => SEG.map((x) => ({ ...x, v: s[x.k] || 0 }));

function render() {
  drawStatus();
  drawHero();
  drawLines();
  drawTrend();
  drawLoss();
  drawTable();
}

function drawStatus() {
  const h = [`<span><b>${esc(rangeText())}</b></span>`];
  const dt = D.dataTo || {};
  if (dt.v7) h.push(`<span>ข้อมูลเครื่อง (A2/EOL/COMMU) ถึง <b>${esc(dt.v7.slice(11))}</b>${dt.v7.slice(0, 10) !== ymd(new Date()) ? ` ${esc(thDate(dt.v7.slice(0, 10)))}` : ""}</span>`);
  if (dt.a1) h.push(`<span>Automation 1 ถึง <b>${esc(dt.a1.slice(11))}</b>${dt.a1.slice(0, 10) !== ymd(new Date()) ? ` ${esc(thDate(dt.a1.slice(0, 10)))}` : ""}</span>`);
  if (D.scanning) h.push(`<span class="ob-pill warn">⏳ กำลังอ่าน log ของ Automation 1 — ตัวเลขขยับเองเมื่ออ่านเสร็จ</span>`);
  (D.notes || []).forEach((n) => h.push(`<span class="ob-pill warn">⚠ ${esc(n)}</span>`));
  // วันที่ OEE รวม 5 ไลน์ < 10% = ทดลองเครื่อง / รีงาน -> นับทั้งวันเป็นหยุดตามแผน (17 ต.ค. 2026 · oee_board.js lowRunDays) — บอกให้เห็น ไม่เงียบ
  const low = D.lowDays || [];
  if (low.length) h.push(`<span class="ob-pill warn" title="OEE รวม 5 ไลน์ต่ำกว่า ${D.lowRunOee}% = ไม่ได้รันงานจริง (ทดลองเครื่อง / รีงาน) — ทั้งวันนับเป็นหยุดตามแผน · ถ้าวันไหนรันงานจริงแต่ข้อมูลเครื่องไม่มา ให้เช็ค log">🗓️ ${
    low.length === 1 && FROM === TO ? `OEE รวม ${pct(low[0].oee)} ต่ำกว่า ${D.lowRunOee}% — นับทั้งวันเป็นหยุดตามแผน (ทดลองเครื่อง / รีงาน)`
    : `${low.length} วัน OEE รวมต่ำกว่า ${D.lowRunOee}% นับเป็นหยุดตามแผน: ${esc(low.map((x) => thDate(x.d)).join(", "))}`}</span>`);
  $("obStatus").innerHTML = h.join("");
}

function drawHero() {
  const a = D.all;
  const lost = (a.sched || 0) - (a.useful || 0);
  const parts = [...schedParts(a), ...OUTSIDE.map((x) => ({ ...x, v: a[x.k] || 0 }))];
  $("obHero").innerHTML = `
    <div class="ob-eyebrow">AUTOMATION · ${D.lines.length} ไลน์รวมกัน</div>
    <div class="ob-big">${ring(a.oee)}
      <div class="ob-bignum">
        <div class="ob-kv">TEEP <b>${pct(a.teep)}</b></div>
        <div class="ob-kv">เวลาตามแผน <b class="small">${hrs(a.sched)}</b></div>
        <div class="ob-kv">ได้งานจริง <b class="small" style="color:var(--c-useful)">${hrs(a.useful)}</b></div>
        <div class="ob-kv">เสียไป <b class="small" style="color:var(--bad)">${hrs(lost)}</b></div>
      </div>
    </div>
    <div>
      <div class="ob-river-cap"><span>เวลาทั้งหมด ${hrs(a.total)} (ทุกไลน์รวม)</span><span>ยังไม่ระบุสาเหตุ ${hrs(a.unkOpen)}</span></div>
      ${bar(parts, a.total, true)}
    </div>
    <div class="ob-keys">${parts.filter((p) => p.v > 0).map((p) => `<span class="ob-key"><i class="seg-${p.k}"></i>${esc(p.t.replace(/ \(.*\)/, ""))} <b>${((p.v / a.total) * 100).toFixed(0)}%</b></span>`).join("")}</div>`;
}

function drawLines() {
  $("obLines").innerHTML = D.lines.map((l) => {
    const s = l.sum, off = !(s.sched > 0);
    const day = TO;
    // Plan Stop ที่ไม่ใส่เวลาจบ ลากมาถึงตอนนี้ (17 ต.ค. 2026) — ยังไม่กด Plan Start · ไม่มีแผน = ไม่ใช่ "ไม่ได้เดิน" เฉย ๆ
    const plan = off && (l.planAll || l.planSince);
    const since = l.planSince ? `ตั้งแต่ ${esc(l.planSince.slice(8, 10))}/${esc(l.planSince.slice(5, 7))} ${esc(l.planSince.slice(11))}` : "";
    const todo = s.unkOpen >= 1
      ? `<a class="ob-todo has" href="/linestop?zone=AUTOMATION&line=${l.code}&day=${day}" data-stop><span>⚠ ยังไม่ระบุสาเหตุ ${hrs(s.unkOpen)}</span><span>ใส่ใน Line Stop →</span></a>`
      : l.lowRun ? `<span class="ob-todo" title="OEE รวม 5 ไลน์ต่ำกว่า ${D.lowRunOee}% = ทดลองเครื่อง / รีงาน — ทั้งวันนับเป็นหยุดตามแผน"><span>🗓️ OEE รวม &lt; ${D.lowRunOee}%</span></span>`
      : l.planSince ? `<a class="ob-todo has" href="/linestop?zone=AUTOMATION&line=${l.code}&day=${day}" data-stop title="หยุดตามแผน — เริ่มเดินแล้วกด Plan Start ใน Line Stop"><span>🗓️ ${since}</span><span>Plan Start →</span></a>`
      : `<span class="ob-todo">${off ? "ไม่มีเวลาตามแผน" : "✓ ทุกนาทีมีสาเหตุ"}</span>`;
    return `<div class="ob-card${SEL === l.code ? " on" : SEL ? " dim" : ""}" role="button" tabindex="0" data-line="${l.code}" style="--lc:${lc(l.code)}" aria-pressed="${SEL === l.code}">
      <div class="ob-ch"><b>${esc(l.name)}</b><small${ctTip(l)}>CT ${n1(l.ct)} วิ${ctAuto(l) ? " ⚡" : ""}</small></div>
      <div class="ob-cb">${ring(off ? null : s.oee)}
        <div class="ob-cstats">
          ${off ? `<span class="ob-off">${plan ? "หยุดตามแผน" : "ไม่ได้เดิน"}</span>` : `<span>TEEP <b>${pct(s.teep)}</b></span>`}
          <span>ชิ้นดี <b>${n0(s.good)}</b></span>
          ${s.ng ? `<span>ของเสีย <b>${n0(s.ng)}</b></span>` : ""}
        </div>
      </div>
      ${bar(schedParts(s), s.sched)}
      ${l.over ? `<span class="ob-warn" title="ชิ้นดี × CT มากกว่าเวลาตามแผนบางวัน — CT อาจสูงเกินจริง (ตัด Useful ไว้ที่เวลาตามแผน)">⚠ บางวันชิ้นเกินเวลา — เช็ค CT</span>` : ""}
      ${todo}
    </div>`;
  }).join("");
  $("obLines").querySelectorAll(".ob-card").forEach((c) => {
    const pick = () => { SEL = SEL === c.dataset.line ? "" : c.dataset.line; lsSet("ob_sel", SEL); drawLines(); drawTrend(); drawLoss(); };
    c.onclick = (e) => { if (e.target.closest("[data-stop]")) return; pick(); };
    c.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && !e.target.closest("[data-stop]")) { e.preventDefault(); pick(); } };
  });
}

/* ---------- กราฟ (SVG วาดเอง — ไม่โหลดไลบรารี) ---------- */
function drawTrend() {
  const box = $("obTrend");
  const W = Math.max(280, box.clientWidth), H = Math.max(160, box.clientHeight);
  const m = { l: 38, r: 10, t: 12, b: 24 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const lines = SEL ? D.lines.filter((l) => l.code === SEL) : D.lines;
  const single = FROM === TO;
  const svg = (inner) => `<svg viewBox="0 0 ${W} ${H}" role="img">${inner}</svg>`;
  const legend = (items) => items.map(([c, t]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join("");
  if (single) {
    // วันเดียว: ชิ้นต่อชั่วโมง (07 → 06) — ซ้อนกันทีละไลน์
    $("obTrendT").textContent = "ชิ้นต่อชั่วโมง" + (SEL ? " · " + lines[0].name : "");
    const series = lines.filter((l) => l.hrs && l.hrs.some((x) => x > 0));
    if (!series.length) { box.innerHTML = `<div class="ob-empty">ยังไม่มีชิ้นงานจาก log เครื่องในวันนี้</div>`; $("obTrendL").innerHTML = ""; return; }
    const tot = Array.from({ length: 24 }, (_, i) => series.reduce((s, l) => s + (l.hrs[i] || 0), 0));
    const max = niceMax(Math.max(...tot));
    const bw = iw / 24;
    let g = gridY(max, m, iw, ih, (v) => n0(v));
    for (let i = 0; i < 24; i++) {
      let y0 = m.t + ih;
      series.forEach((l) => {
        const v = l.hrs[i] || 0;
        if (!v) return;
        const h = (v / max) * ih;
        y0 -= h;
        g += `<rect class="bar" x="${m.l + i * bw + 2}" y="${y0}" width="${Math.max(1, bw - 4)}" height="${h}" rx="2" fill="${lc(l.code)}"><title>${pad((i + SHIFT_H) % 24)}:00 · ${esc(l.name)} ${n0(v)} ชิ้น</title></rect>`;
      });
      if (i % 2 === 0) g += `<g class="ax"><text x="${m.l + i * bw + bw / 2}" y="${H - 6}" text-anchor="middle">${pad((i + SHIFT_H) % 24)}</text></g>`;
    }
    box.innerHTML = svg(g);
    $("obTrendL").innerHTML = legend(series.map((l) => [lc(l.code), l.name]));
    return;
  }
  // หลายวัน: OEE รายวัน — ทุกไลน์ = เส้น · เลือกไลน์ = แท่งสีตามระดับ
  $("obTrendT").textContent = "OEE รายวัน" + (SEL ? " · " + lines[0].name : "");
  const days = [];
  for (let d = FROM; d <= TO; d = addDay(d, 1)) days.push(d);
  const n = days.length, step = iw / n;
  const x = (i) => m.l + step * i + step / 2;
  const y = (v) => m.t + ih - (Math.min(100, v) / 100) * ih;
  let g = gridY(100, m, iw, ih, (v) => v + "%");
  g += `<line class="tgt" x1="${m.l}" x2="${m.l + iw}" y1="${y(TARGET)}" y2="${y(TARGET)}"/><text class="tgt-t" x="${m.l + iw - 2}" y="${y(TARGET) - 4}" text-anchor="end">${TARGET}%</text>`;
  const every = Math.ceil(n / Math.max(2, Math.floor(iw / 46)));
  days.forEach((d, i) => { if (i % every === 0 || n <= 8) g += `<g class="ax"><text x="${x(i)}" y="${H - 6}" text-anchor="middle">${+d.slice(8)}${d.slice(8) === "01" || i === 0 ? " " + TH_MON[+d.slice(5, 7) - 1] : ""}</text></g>`; });
  const byDay = (l) => { const o = {}; l.days.forEach((r) => { o[r.d] = r; }); return o; };
  if (SEL) {
    const l = lines[0], bd = byDay(l), bw = Math.min(28, step * 0.7);
    days.forEach((d, i) => {
      const r = bd[d];
      if (!r || r.oee == null) return;
      g += `<rect class="bar" x="${x(i) - bw / 2}" y="${y(r.oee)}" width="${bw}" height="${m.t + ih - y(r.oee)}" rx="3" style="fill:var(--${band(r.oee).slice(5)})"><title>${thDate(d)} · OEE ${pct(r.oee)} · TEEP ${pct(r.teep)} · ชิ้นดี ${n0(r.good)}</title></rect>`;
    });
    $("obTrendL").innerHTML = legend([["var(--good)", `≥ ${TARGET}%`], ["var(--mid)", "65–85%"], ["var(--bad)", "< 65%"]]);
  } else {
    lines.forEach((l) => {
      const bd = byDay(l);
      let path = "", pen = false;
      days.forEach((d, i) => {
        const r = bd[d];
        if (!r || r.oee == null) { pen = false; return; }
        path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(r.oee).toFixed(1)}`; pen = true;
      });
      if (path) g += `<path class="ln" d="${path}" stroke="${lc(l.code)}"/>`;
      days.forEach((d, i) => {
        const r = bd[d];
        if (r && r.oee != null) g += `<circle class="dot" cx="${x(i)}" cy="${y(r.oee)}" r="${n > 40 ? 2.5 : 3.5}" fill="${lc(l.code)}"><title>${esc(l.name)} · ${thDate(d)} · OEE ${pct(r.oee)}</title></circle>`;
      });
    });
    $("obTrendL").innerHTML = legend(lines.map((l) => [lc(l.code), l.name]));
  }
  box.innerHTML = svg(g);
}
function niceMax(v) {
  if (!(v > 0)) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
function gridY(max, m, iw, ih, fmt) {
  let g = `<g class="grid">`;
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i, yy = m.t + ih - (i / 4) * ih;
    g += `<line x1="${m.l}" x2="${m.l + iw}" y1="${yy}" y2="${yy}"/><text x="${m.l - 6}" y="${yy + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  return g + `</g>`;
}

/* ---------- เวลาตามแผนหายไปไหน ---------- */
function drawLoss() {
  const l = SEL ? D.lines.find((x) => x.code === SEL) : null;
  const s = l ? l.sum : D.all;
  $("obLossT").textContent = "เวลาตามแผนหายไปไหน" + (l ? " · " + l.name : "");
  if (!(s.sched > 0)) { $("obLoss").innerHTML = `<div class="ob-empty" style="padding:28px 0">ไม่มีเวลาตามแผนในช่วงนี้</div>`; return; }
  const rows = SEG.filter((x) => x.k !== "useful").map((x) => ({ ...x, v: s[x.k] || 0 })).sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...rows.map((r) => r.v));
  const swatch = (k) => (k === "unkOpen" ? "repeating-linear-gradient(135deg,var(--c-unkopen) 0 3px,transparent 3px 5px),var(--track)" : `var(--c-${k.toLowerCase()})`);
  const color = (k) => ({ nq: "var(--c-nq)", bd: "var(--c-bd)", co: "var(--c-co)", wait: "var(--c-wait)", unkRec: "var(--c-unkrec)", unkOpen: "var(--c-unkopen)" }[k]);
  const ls = `/linestop?zone=AUTOMATION${l ? `&line=${l.code}&day=${TO}` : ""}`;
  $("obLoss").innerHTML = `
    <div class="ob-lrow" style="padding-top:0"><span class="nm"><i style="background:var(--c-useful)"></i>ได้งานจริง</span>
      <span class="tr"><i style="width:${(s.useful / s.sched) * 100}%;background:var(--c-useful)"></i></span>
      <span class="v">${hrs(s.useful)}<small>${pct(s.oee)}</small></span></div>
    ${rows.map((r) => `<div class="ob-lrow${r.k === "unkOpen" && r.v >= 1 ? " open" : ""}">
      <span class="nm"><i style="background:${swatch(r.k)}"></i>${esc(r.t)}</span>
      <span class="tr"><i style="width:${(r.v / max) * 100}%;background:${r.k === "unkOpen" ? swatch(r.k) : color(r.k)}"></i></span>
      <span class="v">${hrs(r.v)}<small>${((r.v / s.sched) * 100).toFixed(1)}%</small></span></div>`).join("")}
    <div class="ob-lnote">เวลาตามแผน ${hrs(s.sched)} = ทั้งหมด ${hrs(s.total)} − ไม่มีงาน ${hrs(s.noload)} − หยุดตามแผน ${hrs(s.plan)}<br>
      <b>ยังไม่ระบุสาเหตุ</b> = เวลาที่ไลน์เดินไม่เต็มแต่ยังไม่มีใครบันทึกใน <a href="${ls}">Line Stop</a> — บันทึกแล้วย้ายไปหมวดที่ถูกเอง</div>`;
}

/* ---------- ตารางแบบชีต Summary ---------- */
function drawTable() {
  const C = [
    ["total", "Total Time"], ["sched", "Schedule Time"], ["useful", "Useful Time"], ["good", "Q'ty"], ["oee", "OEE"], ["teep", "TEEP"],
    ["noload", "No load", "noload"], ["plan", "Plan stop", "plan"], ["wait", "Wait Material", "wait"], ["co", "Change Over", "co"],
    ["bd", "Break Down", "bd"], ["nq", "Non Quality", "nq"], ["unk", "Unknow", "unkrec"],
  ];
  const cell = (s, k) => {
    if (k === "oee") return `<td class="oee ${band(s.oee)}">${pct(s.oee)}</td>`;
    if (k === "teep") return `<td>${pct(s.teep)}</td>`;
    if (k === "good") return `<td title="ชิ้นดีจาก log เครื่อง">${s.good == null ? "–" : n0(s.good)}</td>`;
    if (["total", "sched", "useful"].includes(k)) return `<td>${n1(s[k])}</td>`;
    const base = k === "noload" || k === "plan" ? s.total : s.sched;
    const p = base > 0 ? ((s[k] / base) * 100).toFixed(1) + "%" : "–";
    const extra = k === "unk" && s.unkOpen >= 1 ? ` title="ยังไม่ระบุสาเหตุ ${n1(s.unkOpen)} นาที · ระบุว่าไม่ทราบ ${n1(s.unkRec)} นาที"` : "";
    return `<td${extra}>${n1(s[k])}<small>${p}</small></td>`;
  };
  $("obTbl").innerHTML = `<thead><tr><th>Line</th>${C.map(([, t, sw]) => `<th>${sw ? `<i style="background:var(--c-${sw})"></i>` : ""}${t}</th>`).join("")}</tr></thead>
    <tbody>${D.lines.map((l) => `<tr><td><i style="background:${lc(l.code)}"></i>${esc(l.name)}</td>${C.map(([k]) => cell(l.sum, k)).join("")}</tr>`).join("")}
    <tr class="tot"><td>รวม AUTOMATION</td>${C.map(([k]) => (k === "good" ? `<td title="ชิ้นงานคนละไลน์คนละขั้น รวมกันไม่ได้">–</td>` : cell(D.all, k))).join("")}</tr></tbody>`;
  /* เวลารายกระบวนการ (3 พ.ย. 2026 หน้างาน: "เอาเวลาไปเพิ่มใน OEE") — กรอบเน้น = กระบวนการที่ใช้เป็น CT ของไลน์
   * A1 = FCT (คอขวด) · A2 = Tightness Test (ปลายไลน์ สถานีอื่นเดินตามจังหวะเดียวกัน) · ไลน์ไหนไม่มีตาราง (COMMU) แสดงแค่ CT ด้านล่าง */
  const n2 = (x) => (Math.round(x * 100) / 100).toString();
  const procRows = D.lines.filter((l) => D.ctProc && D.ctProc[l.code]).map((l) => {
    const p = D.ctProc[l.code];
    const cells = p.steps.map(([name, sec, src, main]) => `<span class="ob-pstep${main ? " top" : ""}"><b>${esc(name)}</b> ${n2(sec / p.per)} วิ/ชิ้น<small>${p.per > 1 ? `${n2(sec)} วิ/${p.per} ชิ้น · ` : ""}${src === "real" ? "ข้อมูลจริง" : "จับเวลา"}</small></span>`).join("");
    return `<div class="ob-proc-row"><div class="ob-proc-line">${esc(l.name)}<small${ctTip(l)}>CT ใช้คำนวณ ${n1(l.ct)} วิ${ctAuto(l) ? " ⚡ ตามรอบจริง" : ""}</small></div><div class="ob-steps">${cells}</div></div>`;
  }).join("");
  $("obFoot").innerHTML = `${procRows ? `<div class="ob-proc"><h3>เวลารายกระบวนการ <small>กรอบเน้น = ใช้เป็น CT ของไลน์ · CT ชุดนี้ใช้ตั้งแต่วันกะ ${esc(D.ctSince || "")} วันก่อนหน้าคงค่าเดิม</small></h3>${procRows}</div>` : ""}
    <span><span>CT ที่ใช้ (วินาที/ชิ้น):</span> ${D.lines.map((l) => `${esc(l.name)} <b>${n1(l.ct)}</b>${ctAuto(l) ? ` <small class="ob-ct-auto"${ctTip(l)}>⚡ ตามรอบจริง · มาตรฐาน ${n1(l.ctInfo.base)}</small>` : ""}`).join(" · ")}</span>
    <span class="ob-ct-note">⚡ = ไลน์เร็วกว่ามาตรฐานตั้งแต่ 1.5% → CT ตามรอบจริง (เฉลี่ย 2 วันล่าสุดที่เดิน) · ไลน์ช้าลง CT ไม่ขึ้นตาม OEE ลดตามจริง</span>
    <button type="button" class="ob-btn" id="ctOpen">⚙️ แก้ CT</button>`;
  $("ctOpen").onclick = openCt;
}

/* CT ตามรอบจริง (26 พ.ย. 2026) — server ส่ง ctInfo {src, base, real, days} ต่อไลน์ (ของวันสุดท้ายในช่วงที่ดู) */
const ctAuto = (l) => !!(l.ctInfo && l.ctInfo.src === "auto");
function ctTip(l) {
  const c = l.ctInfo;
  if (!c || c.real == null) return "";
  const t = `รอบจริง ${n1(c.real)} วิ (${(c.days || []).map(thDate).join(", ")}) · มาตรฐาน ${n1(c.base)} วิ`;
  return ` title="${esc(t)}"`;
}

/* ---------- แก้ CT (ผู้ดูแล) ---------- */
function openCt() {
  $("ctGrid").innerHTML = D.lines.map((l) => {
    const def = D.ctDefault[l.code], cur = D.ct[l.code];
    return `<label for="ct_${l.code}">${esc(l.name)}<small>ค่าตั้งต้น ${n1(def)} วิ</small></label>
      <input id="ct_${l.code}" type="number" inputmode="decimal" min="1" max="600" step="0.1" placeholder="${def}" value="${cur !== def ? cur : ""}" />`;
  }).join("");
  $("ctErr").textContent = ""; $("ctPw").value = "";
  $("ctModal").hidden = false;
  setTimeout(() => $("ct_" + D.lines[0].code).focus(), 30);
}
async function saveCt() {
  const ct = {};
  D.lines.forEach((l) => { const v = $("ct_" + l.code).value.trim(); ct[l.code] = v === "" ? 0 : +v; });
  const btn = $("ctSave"), old = btn.textContent;
  btn.disabled = true; btn.textContent = "กำลังบันทึก…"; $("ctErr").textContent = "";
  try {
    await api("/api/oee-board/ct", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ct, password: $("ctPw").value }) });
    $("ctModal").hidden = true;
    load();
  } catch (e) { $("ctErr").textContent = e.message; }
  finally { btn.disabled = false; btn.textContent = old; }
}

/* ---------- เริ่ม ---------- */
function initTheme() {
  const apply = (dark) => {
    document.body.classList.toggle("dark", dark);
    document.documentElement.classList.remove("ob-dark-pre");
    $("obTheme").textContent = dark ? "☀️" : "🌙";
  };
  const saved = lsGet("dcm_theme");
  apply(saved ? saved === "dark" : !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches));
  $("obTheme").onclick = () => { const d = !document.body.classList.contains("dark"); apply(d); lsSet("dcm_theme", d ? "dark" : "light"); if (D) drawTrend(); };
}
function boot() {
  initTheme();
  const dept = QS.get("dept");
  $("obHome").href = "/?" + new URLSearchParams({ ...(dept ? { dept } : {}), zone: "AUTOMATION" }).toString();
  if (window.I18N && I18N.href) { $("obHome").href = I18N.href($("obHome").href); }
  const saved = lsGet("ob_preset") || "today";
  const rng = (lsGet("ob_range") || "").split("|");
  if (saved === "custom" && rng.length === 2 && /^\d{4}-\d\d-\d\d$/.test(rng[0])) setRange(rng[0], rng[1]);
  else setPreset(PRESETS.some(([k]) => k === saved) ? saved : "today");
  $("obFrom").onchange = () => { if ($("obFrom").value) setRange($("obFrom").value, TO); };
  $("obTo").onchange = () => { if ($("obTo").value) setRange(FROM, $("obTo").value); };
  $("obPrev").onclick = () => { const n = dayDiff(FROM, TO) + 1; setRange(addDay(FROM, -n), addDay(TO, -n)); };
  $("obNext").onclick = () => { const n = dayDiff(FROM, TO) + 1; setRange(addDay(FROM, n), addDay(TO, n)); };
  document.querySelectorAll("[data-close]").forEach((b) => { b.onclick = () => { $("ctModal").hidden = true; }; });
  $("ctModal").onclick = (e) => { if (e.target === $("ctModal")) $("ctModal").hidden = true; };
  $("ctSave").onclick = saveCt;
  $("ctPw").onkeydown = (e) => { if (e.key === "Enter") saveCt(); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("ctModal").hidden = true; });
  let rt = 0;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (D) drawTrend(); }, 150); });
  // ดูช่วงที่รวมวันนี้: A2/EOL/COMMU มาจาก Serial_data สด (2 พ.ย. 2026) — ถามใหม่ทุกนาที (server จำผล 60 วิ) · เที่ยงคืน/07:00 "วันนี้" เลื่อนตาม preset
  clearInterval(timer);
  timer = setInterval(() => {
    if (!$("ctModal").hidden) return;
    if (PRESET !== "custom") { const [f, t] = presetRange(PRESET); if (f !== FROM || t !== TO) { FROM = f; TO = t; syncRange(); } }
    if (TO === shiftToday()) load();
  }, 60e3);
  // Line Stop บันทึก/แก้ = server broadcast → คำนวณใหม่ (liveSync รอให้ปิดหน้าต่าง CT ก่อน)
  if (typeof liveSync === "function") liveSync({ page: "oee-board", onUpdate: load, busy: () => !$("ctModal").hidden });
}
boot();
