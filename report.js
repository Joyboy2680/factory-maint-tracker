// ============ รายงานสรุป Daily + PM เป็น PDF (25 ก.ย. 2026) ============
// หน้างานสั่ง: "อยากได้ Auto Export Summary เพิ่มเข้าไป เป็นของ DAILY PM ทั้งส่งเมลล์ให้ทุกอาทิตย์ ...
//             ส่งไปพร้อมกับเมลล์ APPROVE เลยก็ได้ ... EXPORT ลงที่ export excel · ขอแบบสรุปผลแบบที่เขาทำ Report ออกมาเป็น .pdf"
//
// ไฟล์นี้ไม่รู้จัก store — server.js คำนวณข้อมูล (reportDataOf) แล้วส่งเข้ามา · ที่นี่แค่วาด HTML + แปลงเป็น PDF
// PDF ทำด้วย Edge/Chrome แบบ headless (--print-to-pdf) — เป็นโปรเซสแยก ไม่บล็อก server
//   ไม่มี Edge/Chrome (Linux container) = คืน null ผู้เรียกส่งเป็น .html แทน
// ⚠ ข้อความในรายงานเป็นไทยทั้งหมด ตั้งใจไม่ผ่านระบบแปล (เหมือนเมล/Excel ที่ส่งออก)
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFile } = require("child_process");

const TH_MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dTH = (ymd) => { const [y, m, d] = String(ymd).split("-").map(Number); return `${d} ${TH_MON[m - 1]} ${String(y + 543).slice(2)}`; };
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/* สถานะ = สีสงวน + ไอคอน/ข้อความเสมอ (ไม่ใช้สีอย่างเดียว — พิมพ์ขาวดำก็ยังอ่านออก) */
const ST = {
  good: { c: "#15803d", bg: "#dcfce7" }, warn: { c: "#b45309", bg: "#fef3c7" },
  bad: { c: "#b91c1c", bg: "#fee2e2" }, none: { c: "#64748b", bg: "#f1f5f9" },
};
const PM_CELL = {
  approved: { t: "✓", s: "good", h: "ทำครบ + อนุมัติแล้ว" },
  done: { t: "●", s: "good", h: "ทำครบ รออนุมัติ" },
  partial: { t: "◐", s: "warn", h: "ทำบางข้อ" },
  none: { t: "✕", s: "bad", h: "ยังไม่ได้ทำ" },
  pre: { t: "", s: "none", h: "ยังไม่เริ่มใช้" },
  // เดือนปัจจุบันที่ยังไม่จบและยังไม่ได้ทำ — ไม่ใช่ "ขาด" (ยังมีเวลา) จึงเป็นสีส้มไม่ใช่แดง
  open: { t: "…", s: "warn", h: "ยังไม่ได้ทำ (เดือนยังไม่จบ)" },
};
const pmState = (st, isOpenMonth) => (isOpenMonth && st === "none" ? "open" : st);

/* กราฟแท่ง % เช็คครบรายวัน — ซีรีส์เดียว สีเดียว ไม่ต้องมีคำอธิบายสี (ชื่อกราฟบอกแล้ว)
 * แท่งปลายมน 4px ติดฐาน · เว้นช่อง 2px · ป้ายตัวเลขเฉพาะวันที่ต่ำสุด (ไม่ใส่ทุกแท่ง) · เส้นกริดจาง */
function dailyChart(series, accent) {
  if (!series.length) return "";
  const W = 700, H = 150, L = 34, B = 22, T = 10;
  const n = series.length, slot = (W - L) / n, bw = Math.max(3, Math.min(18, slot - 2));
  const y = (v) => T + (H - T - B) * (1 - v / 100);
  const grid = [0, 50, 100].map((v) => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="#e2e8f0" stroke-width="1"/>
    <text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#64748b">${v}%</text>`).join("");
  const min = series.reduce((a, s) => (s.exp && (a == null || s.p < a.p) ? s : a), null);
  const bars = series.map((s, i) => {
    const x = L + i * slot + (slot - bw) / 2;
    if (!s.exp) return "";
    const top = y(s.p), h = Math.max(0, y(0) - top), r = Math.min(4, bw / 2, h);
    // ปลายมนเฉพาะด้านบน ฐานตรง (แท่งติดเส้นศูนย์)
    const d = h <= 0 ? "" : `M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${y(0)} Z`;
    return d ? `<path d="${d}" fill="${accent}"/>` : "";
  }).join("");
  const step = Math.ceil(n / 16);
  const labels = series.map((s, i) => (i % step === 0 || i === n - 1)
    ? `<text x="${L + i * slot + slot / 2}" y="${H - 6}" text-anchor="middle" font-size="10" fill="#64748b">${+s.day.slice(8)}</text>` : "").join("");
  const minLbl = min && min.p < 100 ? (() => {
    const i = series.indexOf(min), x = L + i * slot + slot / 2;
    return `<text x="${x}" y="${Math.max(T + 10, y(min.p) - 5)}" text-anchor="middle" font-size="10" font-weight="700" fill="#0f172a">${min.p}%</text>`;
  })() : "";
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="เปอร์เซ็นต์เครื่องที่เช็คแล้วรายวัน">${grid}${bars}${labels}${minLbl}</svg>`;
}

function reportHtml(D) {
  const accent = D.color || "#2563eb";
  const k = D.kpi;
  /* การ์ดตัวเลข: ป้ายเป็นภาษาพูด + บรรทัดเล็กบอกว่านับอะไร (16 พ.ย. 2026)
   * หน้างาน: "ทำสรุปให้เข้าใจง่ายขึ้นกว่านี้ได้ไหมเพราะมันงงอยู่" — เดิม "วัน·เครื่อง ที่ขาดเช็ค" / "เช็คครบตามวัน" อ่านแล้วไม่รู้ว่านับอะไร */
  const tile = (v, l, s, h) => `<div class="tile${s ? " t-" + s : ""}"><b>${v}</b><span>${l}</span>${h ? `<i>${h}</i>` : ""}</div>`;
  const pmMonName = TH_MON[D.pmMonths[D.pmMonths.length - 1] - 1] || "";
  // สรุปประโยคเดียวบนสุด — อ่านบรรทัดนี้บรรทัดเดียวก็รู้เรื่อง
  const sumLine = [
    k.completion >= 95 ? `เช็คครบเกือบทุกวัน (${k.completion}%)`
      : `เช็คไปแล้ว ${k.completion}% ของที่ต้องเช็ค — ไม่ได้เช็ค ${k.missing} ครั้ง`,
    k.ngRecords ? `เจอปัญหา (NG) ${k.ngRecords} ใบ${k.ngOpen ? ` · ยังไม่แก้ ${k.ngOpen} ข้อ` : " · แก้ครบแล้ว"}` : "ไม่เจอปัญหา (NG)",
    k.pending ? `รอหัวหน้า Approve ${k.pending} ใบ` : "Approve ครบแล้ว",
    k.pmTotal ? `PM เดือน ${pmMonName} ทำแล้ว ${k.pmDone} จาก ${k.pmTotal} เครื่อง` : "",
  ].filter(Boolean).join(" · ");
  /* โชว์เฉพาะเครื่องที่เริ่มใช้แล้ว — FCT มี 260 เครื่อง ส่วนใหญ่ยังไม่เคยมีใบ ตารางยาว 250 แถวของ "ยังไม่เริ่มใช้"
   * อ่านไม่ได้ และ Edge บนเครื่อง RAM น้อยพิมพ์เป็น PDF ไม่ออกเลย (เจอจริง 25 ก.ย. 2026) · ที่เหลือบอกเป็นตัวเลขบรรทัดเดียว */
  const used = D.machines.filter((m) => m.expected);
  const idle = D.machines.length - used.length;
  const pmUsed = D.pm.filter((m) => m.months.some((s) => s !== "pre"));
  const pmIdle = D.pm.length - pmUsed.length;
  const mRows = used.map((m) => {
    const miss = m.expected ? m.expected - m.checked : 0;
    const pm = m.pm ? PM_CELL[pmState(m.pm, D.pmOpen)] : null;
    return `<tr>
      <td class="nm">${esc(m.name)}<small>${esc(m.code)}</small></td>
      <td class="c">${m.expected ? `${m.checked}/${m.expected}` : "—"}</td>
      <td class="c">${m.expected ? `<span class="pill p-${miss ? "bad" : "good"}">${miss ? "✕ " + miss : "✓ 0"}</span>` : '<span class="mut">ยังไม่เริ่มใช้</span>'}</td>
      <td class="c">${m.ng ? `<span class="pill p-bad">! ${m.ng}</span>` : "0"}</td>
      <td class="c">${m.pending ? `<span class="pill p-warn">${m.pending}</span>` : "0"}</td>
      <td class="c">${m.last ? dTH(m.last) : "—"}</td>
      <td class="c">${pm ? `<span class="pill p-${pm.s}">${pm.t} ${pm.h}</span>` : '<span class="mut">ไม่มีใบ PM</span>'}</td>
    </tr>`;
  }).join("");
  const ngRows = D.ng.map((x) => `<tr>
      <td class="c">${dTH(x.date)}</td><td>${esc(x.machine)}</td><td>${esc(x.no)}. ${esc(x.item)}</td>
      <td>${esc(x.problem || "—")}${x.fix ? `<br><small>แก้: ${esc(x.fix)}</small>` : ""}</td>
      <td class="c">${x.done ? '<span class="pill p-good">✓ แก้แล้ว</span>' : '<span class="pill p-bad">✕ ค้าง</span>'}</td></tr>`).join("");
  const pmHead = D.pmMonths.map((mo) => `<th class="c">${TH_MON[mo - 1]}</th>`).join("");
  const pmRows = pmUsed.map((m) => `<tr><td class="nm">${esc(m.name)}</td>${m.months.map((st, i) => {
    const c = PM_CELL[pmState(st, D.pmOpen && i === m.months.length - 1)] || PM_CELL.pre;
    return `<td class="c pm s-${c.s}" title="${c.h}">${c.t}</td>`;
  }).join("")}</tr>`).join("");
  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8">
<title>รายงานสรุป ${esc(D.zoneName)} ${esc(D.periodLabel)}</title>
<style>
  @page{size:A4;margin:12mm 11mm 14mm;}
  *{box-sizing:border-box;}
  body{margin:0;font-family:"Leelawadee UI","Tahoma",sans-serif;color:#0f172a;font-size:11.5px;line-height:1.45;
    -webkit-print-color-adjust:exact;print-color-adjust:exact;}
  .head{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid ${accent};padding-bottom:8px;margin-bottom:12px;}
  .head h1{margin:0;font-size:20px;}
  .head .z{display:inline-block;background:${accent};color:#fff;border-radius:6px;padding:2px 10px;font-size:13px;margin-right:8px;vertical-align:3px;}
  .head .sub{color:#475569;font-size:12px;margin-top:3px;}
  .head .gen{text-align:right;color:#64748b;font-size:10.5px;}
  .tiles{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin-bottom:12px;}
  .tile{border:1px solid #e2e8f0;border-radius:10px;padding:8px 10px;}
  .tile b{display:block;font-size:19px;font-variant-numeric:tabular-nums;}
  .tile span{color:#334155;font-size:10.5px;font-weight:700;display:block;}
  .tile i{display:block;color:#64748b;font-size:9.5px;font-style:normal;margin-top:2px;line-height:1.35;}
  .sum{border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 10px;margin:0 0 10px;font-size:12px;}
  .sum b{color:${accent};}
  .t-good b{color:${ST.good.c};} .t-bad b{color:${ST.bad.c};} .t-warn b{color:${ST.warn.c};}
  h2{font-size:13.5px;margin:16px 0 6px;padding-bottom:4px;border-bottom:1px solid #e2e8f0;}
  .note{color:#64748b;font-size:10.5px;margin:2px 0 6px;}
  table{width:100%;border-collapse:collapse;}
  th{background:#f1f5f9;color:#334155;font-size:10.5px;text-align:left;padding:5px 6px;border-bottom:1px solid #cbd5e1;white-space:nowrap;}
  td{padding:4px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top;}
  tr{page-break-inside:avoid;}
  thead{display:table-header-group;}
  .c{text-align:center;} .nm{font-weight:600;} .nm small{display:block;font-weight:400;color:#64748b;font-size:9.5px;}
  .mut{color:#94a3b8;font-size:10px;}
  small{color:#475569;}
  .pill{display:inline-block;border-radius:99px;padding:1px 8px;font-weight:700;font-size:10.5px;white-space:nowrap;}
  .p-good{background:${ST.good.bg};color:${ST.good.c};} .p-warn{background:${ST.warn.bg};color:${ST.warn.c};}
  .p-bad{background:${ST.bad.bg};color:${ST.bad.c};} .p-none{background:${ST.none.bg};color:${ST.none.c};}
  td.pm{font-weight:800;font-size:12px;padding:3px 2px;}
  .s-good{color:${ST.good.c};background:${ST.good.bg};} .s-warn{color:${ST.warn.c};background:${ST.warn.bg};}
  .s-bad{color:${ST.bad.c};background:${ST.bad.bg};} .s-none{background:repeating-linear-gradient(135deg,#f8fafc 0 4px,#e2e8f0 4px 5px);}
  .legend{display:flex;flex-wrap:wrap;gap:4px 12px;color:#475569;font-size:10px;margin:4px 0;}
  .ok{color:${ST.good.c};font-weight:700;padding:8px 0;}
  .foot{margin-top:16px;color:#94a3b8;font-size:9.5px;border-top:1px solid #e2e8f0;padding-top:6px;}
</style></head><body>
<div class="head">
  <div><h1><span class="z">${esc(D.zoneName)}</span>รายงานสรุป Daily Check &amp; PM</h1>
    <div class="sub">ช่วง ${esc(D.periodLabel)} · นับ ${used.length} เครื่องที่เริ่มใช้แล้ว${idle ? ` (อีก ${idle} เครื่องยังไม่เคยมีใบ Daily — ไม่นับ)` : ""}</div></div>
  <div class="gen">สร้างเมื่อ ${esc(D.generatedAt)}<br>ระบบ Daily Check Machine</div>
</div>
${!used.length ? `<div class="ok" style="color:#475569;font-weight:600;padding:18px 0">ยังไม่มีเครื่องที่เริ่มใช้ในพื้นที่นี้ (ทั้ง ${D.machines.length} เครื่องยังไม่เคยมีใบ Daily) — ยังไม่มีอะไรให้สรุป</div>` : ""}
${used.length ? `<div class="sum"><b>สรุป:</b> ${esc(sumLine)}</div>` : ""}
<div class="tiles"${used.length ? "" : ' style="display:none"'}>
  ${tile(k.completion + "%", "เช็คแล้ว", k.completion >= 95 ? "good" : k.completion >= 80 ? "warn" : "bad",
    k.expected != null ? `เช็ค ${k.checked} จาก ${k.expected} ครั้งที่ต้องเช็ค` : "")}
  ${tile(k.missing, "ครั้งที่ไม่ได้เช็ค", k.missing ? "bad" : "good", "1 ครั้ง = 1 เครื่อง ไม่ได้เช็ค 1 วัน")}
  ${tile(k.ngRecords, "ใบที่เจอปัญหา (NG)", k.ngRecords ? "bad" : "good", "ใบที่มีข้อ X อย่างน้อย 1 ข้อ")}
  ${tile(k.ngOpen, "ปัญหาที่ยังไม่แก้", k.ngOpen ? "bad" : "good", "ข้อ X ที่ยังไม่ได้ติ๊กว่าแก้แล้ว")}
  ${tile(k.pending, "ใบรอหัวหน้า Approve", k.pending ? "warn" : "good", "ช่างบันทึกแล้ว รอหัวหน้ากดอนุมัติ")}
  ${tile(`${k.pmDone}/${k.pmTotal}`, `PM เดือน ${pmMonName} ทำแล้ว`, k.pmTotal && k.pmDone >= k.pmTotal ? "good" : "warn",
    k.pmTotal ? `ทำครบ ${k.pmDone} จาก ${k.pmTotal} เครื่อง` : "เดือนนี้ไม่มีเครื่องต้องทำ PM")}
</div>
<h2>% เครื่องที่เช็คแล้วรายวัน</h2>
<div class="note">นับเฉพาะเครื่องที่เริ่มใช้งานแล้ว (มีใบแรก) · ใบ "-" (อนุมัติวันที่ไม่ได้ใช้) นับว่าเช็คแล้ว</div>
${dailyChart(D.series, accent) || '<div class="note">ยังไม่มีวันในช่วงนี้</div>'}
<h2>สรุปรายเครื่อง</h2>
<div class="note">เรียงจากขาดเช็คมากสุด · เช็ค/ควรเช็ค นับตั้งแต่ใบแรกของเครื่อง</div>
<table><thead><tr><th>เครื่อง</th><th class="c">เช็ค/ควรเช็ค</th><th class="c">ขาด (วัน)</th><th class="c">NG</th><th class="c">รออนุมัติ</th><th class="c">เช็คล่าสุด</th><th class="c">PM เดือนนี้</th></tr></thead>
<tbody>${mRows}</tbody></table>
${idle ? `<div class="note">+ อีก ${idle} เครื่องยังไม่เริ่มใช้ (ยังไม่เคยมีใบ Daily) — ไม่นับในตัวเลขด้านบน</div>` : ""}
<h2>รายการ NG ในช่วงนี้ (${D.ng.length} ข้อ)</h2>
${D.ng.length ? `<table><thead><tr><th class="c">วันที่</th><th>เครื่อง</th><th>ข้อ</th><th>ปัญหาที่พบ / วิธีแก้</th><th class="c">สถานะ</th></tr></thead><tbody>${ngRows}</tbody></table>`
    : '<div class="ok">✓ ไม่พบข้อ NG ในช่วงนี้</div>'}
<h2>PM ปี ${D.pmYear + 543}</h2>
<div class="legend">${Object.values(PM_CELL).map((c) => `<span>${c.t || "▨"} ${c.h}</span>`).join("")}</div>
${pmUsed.length ? `<table><thead><tr><th>เครื่อง</th>${pmHead}</tr></thead><tbody>${pmRows}</tbody></table>` : '<div class="note">พื้นที่นี้ยังไม่มีใบ PM ที่เริ่มทำ</div>'}
${pmIdle ? `<div class="note">+ อีก ${pmIdle} เครื่องยังไม่เคยทำ PM</div>` : ""}
<div class="foot">รายงานนี้สร้างอัตโนมัติจากข้อมูลในระบบ ณ เวลาที่สร้าง — ข้อมูลที่บันทึกหลังจากนี้ไม่อยู่ในไฟล์</div>
</body></html>`;
}

/* หา Edge/Chrome — Windows มี Edge ติดเครื่องเสมอ */
function browserPath() {
  const c = [
    process.env.REPORT_BROWSER,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome",
  ].filter(Boolean);
  return c.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

/* HTML -> PDF (Buffer) ด้วย headless browser · คืน null ถ้าทำไม่ได้ (ผู้เรียกส่ง HTML แทน)
 * ทีละไฟล์ (คิว) — เครื่อง server RAM น้อย เปิด Edge หลายตัวพร้อมกันไม่ได้ */
let _q = Promise.resolve();
function htmlToPdf(html) {
  const run = () => new Promise((resolve) => {
    const exe = browserPath();
    if (!exe) return resolve(null);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dcm-report-"));
    const src = path.join(dir, "r.html"), out = path.join(dir, "r.pdf");
    fs.writeFileSync(src, html, "utf8");
    // ลบโฟลเดอร์ชั่วคราวทีหลัง — Edge ตัวลูกอาจยังจับโปรไฟล์อยู่อีกครู่
    const done = (buf) => { setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} }, 15000); resolve(buf); };
    execFile(exe, ["--headless", "--disable-gpu", "--no-pdf-header-footer", "--no-first-run",
      `--user-data-dir=${path.join(dir, "prof")}`, `--print-to-pdf=${out}`, src],
    { timeout: 90 * 1000, windowsHide: true }, () => {
      /* ⚠ msedge.exe ตัวที่เราเรียก "ออกทันที" (~0.6 วิ) แล้วโปรเซสลูกค่อยเขียน PDF ทีหลัง (วัดได้ ~10 วิ บนเครื่อง server)
       *   อ่านตอน callback เลย = ไม่เจอไฟล์ทุกครั้ง → รอจนไฟล์โผล่และขนาดนิ่ง 2 รอบติด (สูงสุด 60 วิ) */
      let last = -1, n = 0;
      const iv = setInterval(() => {
        n++;
        let size = -1;
        try { size = fs.statSync(out).size; } catch {}
        if (size > 500 && size === last) {
          clearInterval(iv);
          let buf = null;
          try { buf = fs.readFileSync(out); } catch {}
          return done(buf);
        }
        last = size;
        if (n >= 300) { clearInterval(iv); done(null); }   // 150 วิ — FCT 260 เครื่องบนเครื่อง RAM น้อยใช้ ~60 วิ+
      }, 500);
    });
  });
  const p = _q.then(run, run);
  _q = p.catch(() => {});
  return p;
}

module.exports = { reportHtml, htmlToPdf, browserPath, TH_MONTHS };
