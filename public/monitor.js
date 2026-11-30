/* ===== Monitor ผังไลน์ AUTOMATION LINE 1 (2 พ.ย. 2026) — ดู docs/monitor.md =====
 * ผังตามรูปที่หน้างานวาด · ตัวละครเดินตาม "งานจริง" ที่ server บอก ไม่สุ่มเอง (ยกเว้น Production ที่หน้างานสั่งให้เดินไปมา)
 *   Setup: รับงานแล้ว (setting) / รอช่างเช็คหลังใช้ (after) = ช่างเดินไปเครื่อง · Setup เสร็จ/เช็คเสร็จ = เดินกลับ
 *   Daily/PM: มีคนเปิดใบเครื่องนั้นอยู่จริง (/api/monitor/working) = เดินไป · ปิดใบ/บันทึก = เดินกลับ
 *   ⚠ ไม่ใช้ "ใบที่ยังไม่ได้ทำ" เป็นตัวสั่งเดิน — PM ค้างได้ทั้งเดือน ช่างจะไม่กลับ Base เลย ทั้งที่หน้างานสั่ง "อยู่ BASE เป็นหลัก"
 * ผังเขียนเป็นพิกัด 1220x1000 แล้วย่อทั้งก้อน — แก้ตำแหน่งที่ BLOCKS / NODES ที่เดียว */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad2 = (n) => String(n).padStart(2, "0");
  const hm = (v) => { if (!v) return ""; const d = new Date(String(v).replace(" ", "T")); return isNaN(d) ? "" : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const dmHm = (v) => { const d = new Date(String(v).replace(" ", "T")); return isNaN(d) ? "" : `${d.getDate()}/${d.getMonth() + 1} ${hm(v)}`; };
  const W = 1450, H = 1000;
  const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SPEED = REDUCED ? 1e6 : 125;       // หน่วยผังต่อวินาที — Base ไป ICT ราว 13 วินาที

  /* ---------- ผัง (v2 2 พ.ย. 2026): หน้างาน "จัดการวางตำแหน่งให้สมดุลไปเลย ไม่ต้องตรงกับภาพขนาดนั้น เพราะทางซ้ายยังเหลือที่"
   * 4 คอลัมน์เต็มกว้าง: สรุป+Base | EOL·COMMU | AUTOMATION 2 | AUTOMATION 1 · ลำดับบนลงล่างในแต่ละคอลัมน์ยังตามรูปที่หน้างานวาด ---------- */
  const COL2 = 410, A2X = 780, A1X = 1110, A1W = 300;
  const BLOCKS = [
    { id: "UNLOAD", label: "UNLOAD", img: "unload", x: A1X, y: 38, w: A1W, h: 150, line: "A1", setup: "UNLOAD", pad: "un", codes: ["UNLOAD"] },
    { id: "MILLING", label: "MILLING", img: "milling", x: A1X, y: 194, w: A1W, h: 170, line: "A1", setup: "MILLING", pad: "mi", codes: ["MILLING"] },
    { id: "FLIP", label: "FLIP", img: "flip", x: A1X, y: 370, w: A1W, h: 130, line: "A1", setup: "", modelOf: "FCT", pad: "fl", codes: ["FLIP"] },
    { id: "CONV", label: "CONVEYOR", img: "conveyor", x: A1X, y: 506, w: A1W, h: 100, line: "A1", setup: "", modelOf: "FCT", pad: "co", codes: ["FLIPICT"] },
    { id: "FCT", label: "FCT", img: "fct", x: A1X, y: 612, w: A1W, h: 170, line: "A1", setup: "FCT", pad: "fc", codes: ["FCT"] },
    { id: "ICT", label: "ICT", img: "ict", x: A1X, y: 788, w: A1W, h: 170, line: "A1", setup: "ICT", pad: "ic", codes: ["ICT"] },
    { id: "AUTO2", label: "AUTOMATION 2", x: A2X, y: 38, w: 250, h: 920, line: "A2", setup: "AUTO2", pad: "a2_ASSYCOV",
      codes: ["LOADCAR", "DUSTRM", "PRINTLBL", "PRESSFIT", "HEATSTAKE", "ASSYCOV", "DISPENSE", "UVCURE", "AOIUV", "LEAKAGE", "OKNGSEP"] },
    { id: "COMMU", label: "COMMU", img: "commu", x: COL2, y: 38, w: 280, h: 170, line: "COMMU", setup: "COMMU", pad: "cm", codes: ["COMMU"] },
    { id: "RUNIN", label: "RUN-IN", img: "runin", x: COL2, y: 273, w: 280, h: 150, line: "COMMU", setup: "RUNIN", pad: "ru", codes: ["RUNIN"] },
    { id: "EOL3", label: "EOL 03", img: "eol3", x: COL2, y: 488, w: 280, h: 200, line: "EOL3", setup: "EOL3", pad: "e3", codes: ["EOL3"] },
    { id: "EOL4", label: "EOL 04", img: "eol4", x: COL2, y: 753, w: 280, h: 200, line: "EOL4", setup: "EOL4", pad: "e4", codes: ["EOL4"] },
  ];
  const A2_HEAD = 46, A2_ROW = (920 - A2_HEAD) / 11;
  const A2_ART = { LOADCAR: "loadcar", DUSTRM: "dustrm", PRINTLBL: "printlbl", PRESSFIT: "pressfit", HEATSTAKE: "heatstake", ASSYCOV: "assycov", DISPENSE: "dispense", UVCURE: "uvcure", AOIUV: "aoiuv", LEAKAGE: "leakage", OKNGSEP: "okngsep" };
  const BAD_ROW = "OKNGSEP";
  const COUNT_OF_A2 = "LEAKAGE";           // ยอดของ AUTOMATION 2 ทั้งไลน์ = สถานีสุดท้ายที่มีข้อมูล (TIGHTNESS TEST) ห้ามบวกสถานี
  // ยอดทั้งไลน์ AUTOMATION 2 = BAD PART รายชิ้นจาก server (serial_data.js · กติกาเดียวกับการ์ด MachineMonitor) · ยังอ่านไม่ได้ = ถอยไปยอดของปลายไลน์
  const a2Cnt = (kind) => {
    const v = D && D.a2Bad && D.a2Bad[kind];
    if (v) return { ok: v.pass, ng: v.fail, nodata: v.nodata };
    const m = mcOf(COUNT_OF_A2);
    return m && m.count ? { ok: m.count[kind].ok, ng: m.count[kind].ng, nodata: 0 } : { ok: 0, ng: 0, nodata: 0 };
  };
  const BY_CODE = {};
  BLOCKS.forEach((b) => b.codes.forEach((c) => { BY_CODE[c] = b; }));
  const BY_SETUP = {};
  BLOCKS.forEach((b) => { if (b.setup) BY_SETUP[b.setup] = b; });

  // จุดเดิน — p_* = จุดยืนหน้าเครื่อง · i* = จุดยืนใน Base · exit = ประตูเข้า/ออกตอนเปลี่ยนกะ
  const LX = 380, MX = 755, RX = 1070, BY = 982, PX = 1088, EXITY = 562;
  const NODES = {
    desk: [186, 752], i1: [112, 884], i2: [190, 892], i3: [270, 884], iw: [330, 878], door: [LX, 878],
    p_e4: [LX, 853], w_exit: [LX, EXITY], exit: [-50, EXITY], p_e3: [LX, 588], p_ru: [LX, 348], p_cm: [LX, 123],
    wb: [LX, BY], mb: [MX, BY], rb: [RX, BY],
  };
  const EDGES = [["desk", "i2"], ["i1", "i2"], ["i2", "i3"], ["i3", "iw"], ["iw", "door"], ["door", "p_e4"], ["door", "wb"], ["p_e4", "p_e3"], ["p_e3", "w_exit"], ["w_exit", "exit"], ["w_exit", "p_ru"], ["p_ru", "p_cm"], ["wb", "mb"], ["mb", "rb"]];
  const padYOf = (b) => b.y + b.h / 2;
  // AUTOMATION 1 ขวาสุด ไล่จากล่างขึ้นบน (ต่อจาก rb)
  const RIGHT = BLOCKS.filter((b) => b.line === "A1").reverse().map((b) => [b.pad, padYOf(b)]);
  RIGHT.forEach(([k, y], i) => {
    NODES["r_" + k] = [RX, y]; NODES["p_" + k] = [PX, y];
    EDGES.push(["r_" + k, "p_" + k], [i ? "r_" + RIGHT[i - 1][0] : "rb", "r_" + k]);
  });
  // AUTOMATION 2 ยืนตรงสถานีจริง ไล่จากล่างขึ้นบน (ต่อจาก mb)
  const A2B = BLOCKS.find((b) => b.id === "AUTO2");
  const A2Y = (i) => A2B.y + A2_HEAD + A2_ROW * i + A2_ROW / 2;
  A2B.codes.slice().reverse().forEach((c, i, arr) => {
    const k = "p_a2_" + c;
    NODES[k] = [MX, A2Y(arr.length - 1 - i)];
    EDGES.push([i ? "p_a2_" + arr[i - 1] : "mb", k]);
  });
  const padKeyOf = (j) => (j.block.id === "AUTO2" && A2B.codes.includes(j.machine) ? "p_a2_" + j.machine : "p_" + j.block.pad);
  const ADJ = {};
  Object.keys(NODES).forEach((k) => { ADJ[k] = []; });
  EDGES.forEach(([a, b]) => { ADJ[a].push(b); ADJ[b].push(a); });
  const dist = (a, b) => Math.hypot(NODES[a][0] - NODES[b][0], NODES[a][1] - NODES[b][1]);
  function route(from, to) {
    if (from === to) return [];
    const d = { [from]: 0 }, prev = {}, todo = new Set(Object.keys(NODES));
    while (todo.size) {
      let u = null;
      todo.forEach((k) => { if (d[k] != null && (u == null || d[k] < d[u])) u = k; });
      if (u == null || u === to) break;
      todo.delete(u);
      ADJ[u].forEach((v) => { const nd = d[u] + dist(u, v); if (d[v] == null || nd < d[v]) { d[v] = nd; prev[v] = u; } });
    }
    const path = [];
    for (let k = to; k && k !== from; k = prev[k]) path.unshift(k);
    return path;
  }

  /* ---------- วาดผัง ---------- */
  const stage = $("moStage");
  /* ธีมตามช่วงเวลา (4 พ.ย. 2026 หน้างาน: "เช้าปกติ บ่ายอวกาศ เย็นป่า ดึกทะเล ถ้าไม่ค้าง" + "ถ้าเปลี่ยนเครื่องจักร ชุด ENGINEER PRODUCTION ได้ม่ะ") ใช้นาฬิกา server
   * ภาพเครื่อง/ชุดของแต่ละธีมอยู่ใน monitor_img/v3/<ธีม>/ ชื่อไฟล์และขนาดเหมือนกันทุกธีม (monitor_art.py) · ธีมปกติ = v3/ */
  const themeOf = (h) => (h >= 6 && h < 12 ? "normal" : h >= 12 && h < 17 ? "space" : h >= 17 && h < 21 ? "forest" : "ocean");
  const dirOf = (th) => (th === "normal" ? "" : th + "/");
  let themeKey = themeOf(new Date().getHours()), artDir = dirOf(themeKey);
  document.documentElement.dataset.theme = themeKey;
  const ART = (n, dir) => `/monitor_img/v3/${dir == null ? artDir : dir}${n}.png`;
  // ภาพเครื่อง = แถบ 4 เฟรมแนวนอน เล่นด้วย steps() เฉพาะตอนเครื่องเดิน (.mo-mc.sleep/.nolive หยุดเล่น)
  const artEl = (n, w, h, cls) => `<span class="mo-art${cls ? " " + cls : ""}" data-art="${n}" style="--w:${w}px;width:${w}px;height:${h}px;background-image:url(${ART(n)});background-size:${w * 4}px ${h}px;animation-duration:${(1.5 + Math.random() * .7).toFixed(2)}s"></span>`;
  const headEl = (b) => `<span class="mo-name"><i class="mo-led"></i><b>${esc(b.label)}</b><span class="mo-zzz" aria-hidden="true"><i>Z</i><i>Z</i><i>Z</i></span><span class="mo-pips"></span></span>`;
  function buildStage() {
    const lanes = [[LX - 18, 30, 36, 970], [MX - 18, 30, 36, 970], [RX - 18, 30, 36, 970], [LX - 18, BY - 18, RX - LX + 36, 36], [0, EXITY - 18, LX, 36]];
    let html = lanes.map(([x, y, w, h]) => `<div class="mo-lane" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"></div>`).join("");
    html += [["EOL · COMMUNICATION", COL2, 280], ["AUTOMATION 2", A2X, 250, "A2"], ["AUTOMATION 1", A1X, A1W, "A1"]]
      .map(([t, x, w, l]) => `<div class="mo-zone${l ? " l-" + l : ""}" style="left:${x}px;width:${w}px">${esc(t)}</div>`).join("");
    html += [[COL2 + 284, 150], [COL2 + 284, 630], [COL2 + 284, 895]].map(([x, y]) => `<div class="mo-bay" style="left:${x}px;top:${y}px"></div>`).join("");
    Object.keys(NODES).filter((k) => k.startsWith("p_")).forEach((k) => {
      html += `<div class="mo-pad${k.startsWith("p_a2_") ? " sm" : ""}" id="pad_${k}" style="left:${NODES[k][0]}px;top:${NODES[k][1]}px"></div>`;
    });
    html += `<div class="mo-basewrap" style="left:30px;top:590px;width:320px;height:360px">${artEl("base", 320, 360, "live")}<span class="mo-baselbl">ENGINEER BASE</span></div>
      <div class="mo-alarm" id="moAlarm" style="left:272px;top:688px"><i></i><b></b><span id="moAlarmTxt"></span></div>
      <button type="button" class="mo-note" id="moNote" hidden style="left:150px;top:672px" aria-label="กระดาษแปะโต๊ะ กดอ่าน"><i></i><span>ADMIN<br>ไม่อยู่</span></button>`;
    BLOCKS.forEach((b) => {
      const pos = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px`;
      const inner = b.id === "AUTO2"
        ? `<span class="mo-a2head">${headEl(b)}<span class="mo-model"></span></span><span class="mo-foot top"><span class="mo-badges"></span></span>`
          + b.codes.map((c) => `<span class="mo-strow" id="st_${c}" style="height:${A2_ROW}px">${artEl("st_" + A2_ART[c], b.w, A2_ROW)}<span class="mo-sttxt"><b></b><span class="mo-stline"><span class="mo-pips"></span><span class="mo-stcnt"></span></span></span></span>`).join("")
        : `${artEl(b.img, b.w, b.h)}${headEl(b)}<span class="mo-foot"><span class="mo-badges"></span><span class="mo-count" hidden></span><span class="mo-model"></span></span>`;
      html += `<button type="button" class="mo-mc l-${b.line}" id="mc_${b.id}" style="${pos}" aria-label="${esc(b.label)}">${inner}</button>`;
    });
    html += `<div class="mo-holo"><div class="clk" id="moClock">--:--</div><div class="sh" id="moShift"></div>
        <div class="cnt"><div class="g"><b id="moRun">-</b>เครื่องเดิน</div><div><b id="moSleep">-</b>เครื่องหยุด</div><div class="u"><b id="moUnk">-</b>ไม่มีข้อมูลสด</div><div class="r"><b id="moLsN">-</b>Line Stop</div></div></div>
      <div class="mo-key">
        <div><i class="a"></i>สีปกติ = เครื่องเดินอยู่</div>
        <div><i class="b"></i>จาง + Z Z Z = เครื่องหยุด</div>
        <div><i class="e"></i>ไฟเหลือง = ไม่มีข้อมูลสด</div>
        <div><i class="c"></i>กรอบแดงกระพริบ = Line Stop</div>
        <div><i class="d"></i>D = Daily · P = PM (เขียว = ทำแล้ว)</div>
        <div><i class="f"></i>ENGINEER มีป้าย = ทำงานจริง · ไม่มีป้าย = เดินดูเครื่อง</div>
        <div class="mo-keyrow"><small>ไลน์</small><span class="mo-lchip l-A1">A1</span><span class="mo-lchip l-A2">A2</span><span class="mo-lchip l-EOL3">EOL 03</span><span class="mo-lchip l-EOL4">EOL 04</span><span class="mo-lchip l-COMMU">COMMU</span></div>
        <div class="mo-keyrow"><small>งาน</small><span class="mo-b setup">SETUP</span><span class="mo-b daily">DAILY</span><span class="mo-b pm">PM</span><span class="mo-b ls">LINE STOP</span></div>
      </div>`;
    stage.innerHTML = html;
    // AUTOMATION 2 กดรายสถานีได้เหมือน EOL (4 พ.ย. 2026) · หัวก้อน = ดูทั้งไลน์
    $("moNote").onclick = openNote;
    BLOCKS.forEach((b) => { $("mc_" + b.id).onclick = (e) => {
      const row = b.id === "AUTO2" && e.target.closest(".mo-strow");
      openCard(row ? stationBlock(row.id.slice(3)) : b);
    }; });
  }
  // การ์ดรายสถานีของ AUTOMATION 2: ใบ Setup / OEE ยังเป็นของทั้งไลน์ · เดิน-หยุด ยอด Daily PM Line Stop เป็นของสถานีนั้น
  const stationBlock = (code) => ({ ...A2B, id: "st:" + code, label: (mcOf(code) || {}).name || code, codes: [code], stationOf: code });
  const blockById = (id) => (String(id).startsWith("st:") ? stationBlock(id.slice(3)) : BLOCKS.find((x) => x.id === id));
  const stopInBlock = (s, b) => (b.stationOf ? blocksOfStop(s).includes(A2B) && (s.machine === "*" || s.machine === b.stationOf) : blocksOfStop(s).includes(b));

  function fit() {
    const view = $("moView"), narrow = innerWidth <= 860;
    const vw = view.clientWidth, vh = view.clientHeight;
    // มือถือ: ไม่ย่อจนอ่านไม่ได้ ปัดซ้ายขวาดูผังได้ในกล่อง
    const s = narrow ? Math.max(vw / W, .46) : Math.min(vw / W, vh / H);
    if (narrow) view.style.height = Math.ceil(H * s) + "px"; else view.style.height = "";
    const x = narrow ? 0 : Math.max(0, (vw - W * s) / 2), y = narrow ? 0 : Math.max(0, (vh - H * s) / 2);
    stage.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  }

  /* ---------- คน ---------- */
  /* ตัวละครวาดใหม่ทั้งชุด (monitor_art.py) — หน้างาน: "จะเปลี่ยนตัวละครได้นะ ผมว่ามันบัค ๆ ขอเท่ ๆ"
   * ไฟล์เดียวต่อคน: คอลัมน์ 0 = ยืน · 1-4 = เดิน | แถว 0 หน้า · 1 ข้าง (หันซ้าย) · 2 หลัง · ขนาดช่อง 56x80 */
  const FRAME_SEC = .13, CW = 56, CH = 80, ROW = { front: 0, left: 1, right: 1, back: 2 };
  ["m1", "m2", "m3", "m4", "m5", "m6", "f1", "p1", "p2"].forEach((n) => { new Image().src = ART("c_" + n); });
  const people = [];
  function spawn(type, x, y, cls) {
    const el = document.createElement("div");
    el.className = "mo-p" + (cls ? " " + cls : "");
    el.innerHTML = `<div class="mo-spr" data-art="c_${type}" style="background-image:url(${ART("c_" + type)})"></div><div class="mo-tag"></div>`;
    stage.appendChild(el);
    const p = { type, x, y, el, spr: el.querySelector(".mo-spr"), tag: el.querySelector(".mo-tag"), path: [], node: "", dir: "", ft: 0, fi: -1, job: null, home: "", role: "", tagKey: "" };
    pose(p, "front");
    setCol(p, 0);
    place(p);
    people.push(p);
    return p;
  }
  function setCol(p, col) { p.spr.style.backgroundPositionX = `${-col * CW}px`; }
  function pose(p, dir) {
    if (p.dir === dir) return;
    p.dir = dir;
    p.spr.style.backgroundPositionY = `${-ROW[dir] * CH}px`;
    p.el.classList.toggle("flip", dir === "right");
  }
  function place(p) {
    p.el.style.transform = `translate(${p.x}px,${p.y}px)`;
    p.el.style.zIndex = 1000 + Math.round(p.y);
  }
  function setTag(p, text, kind) {
    const k = (kind || "") + "|" + (text || "");
    if (p.tagKey === k) return;
    p.tagKey = k;
    p.tag.textContent = text || "";
    p.tag.className = "mo-tag" + (kind ? " " + kind : "");
  }
  // เดินไป node ปลายทาง — กำลังเดินกลางทางให้ถึงจุดถัดไปก่อนแล้วค่อยเลี้ยว (จะได้ไม่เดินทะลุเครื่อง)
  function goTo(p, dest, extra) {
    const nextNode = p.path.length && p.path[0].n ? p.path[0].n : p.node;
    const head = p.path.length && p.path[0].n ? [p.path[0]] : [];
    const rest = route(nextNode, dest).map((n) => ({ n, x: NODES[n][0], y: NODES[n][1] }));
    p.path = head.concat(rest);
    if (extra) p.path.push({ x: NODES[dest][0] + extra[0], y: NODES[dest][1] + extra[1] });
    p.el.classList.remove("sit", "work");
    if (p.path.length) p.el.classList.add("walk");
    else arrive(p);
  }
  function arrive(p) {
    p.el.classList.remove("walk");
    p.fi = -1; setCol(p, 0);              // หยุดเดิน = กลับท่ายืน
    if (p.away === "leaving") { p.away = "out"; p.el.classList.add("gone"); return; }
    if (p.away === "back") {
      p.away = ""; pose(p, p.role === "prodroam" ? "left" : "front");
      if (p.fetchNext) { p.fetchNext = false; startFetch(); }
      return;
    }
    if (p.leaving) { const i = people.indexOf(p); if (i >= 0) people.splice(i, 1); p.el.remove(); return; }
    if (p.role === "desk" && p.node === "desk") { pose(p, "back"); p.el.classList.add("sit"); p.x = NODES.desk[0]; p.y = NODES.desk[1]; place(p); return; }
    // จุดยืนทุกจุดอยู่ซ้ายของเครื่อง จึงหันขวาเข้าหาเครื่อง
    if (p.job) { p.el.classList.add("work"); pose(p, "right"); return; }
    if (p.wander) { pose(p, "right"); p.wanderUntil = Date.now() + 6000 + Math.random() * 9000; return; }
    if (p.fetch) { fetchStep(p); return; }
    if (p.role === "prodroam") return;
    pose(p, Math.random() < .5 ? "front" : "back");
  }

  /* กะ — ตามที่หน้างานบอก: กะเช้า 4 ชายหมด · กะดึก 3 คน ชาย 2 หญิง 1 · คนนั่งโต๊ะ Base ตลอด 1 คน (นับรวมในนั้น) */
  const CREW = { A: ["m1", "m2", "m3", "m4"], C: ["m5", "m6", "f1"] };
  const IDLE = ["i2", "i1", "i3"];
  // ชื่อ ADMIN รายกะ (6 พ.ย. 2026 หน้างาน: "Admin กะเช้าชื่อ NONNY🐳 กะดึกชื่อ P'NON")
  const ADMIN_NAME = { A: "NONNY🐳", C: "P'NON" };
  /* ผู้ดูแลระบบไม่อยู่ (6 พ.ย. 2026 หน้างาน: "วันที่ 7-13 admin กับ Engineer กะดึกหายไปคนนึง")
   * นับตามวันกะ (07:00) · ADMIN ไม่อยู่ทั้งสองกะ + ช่างกะดึกหาย 1 คน (drop) · โต๊ะว่าง = มีกระดาษแปะ กดแล้วขึ้นประกาศ (openNote) */
  const AWAY = { from: "2026-11-07", to: "2026-11-13", label: "7–13 พ.ย.", drop: { C: ["m6"] } };
  const srvNow = () => new Date(Date.now() + skew);
  const shiftDayOf = (d) => { const x = new Date(d.getTime() - 7 * 3600e3); return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`; };
  const awayNow = () => { const k = shiftDayOf(srvNow()); return k >= AWAY.from && k <= AWAY.to; };
  let crewKey = "", crewN = 0;
  function setCrew(key, animate) {
    if (crewKey === key) return;
    const old = people.filter((p) => p.role === "desk" || p.role === "eng");
    crewKey = key; brkOn = null;
    const sh = key[0], away = key.endsWith("away");
    old.forEach((p) => {
      p.leaving = true; p.job = null; p.role = ""; p.wander = false; p.brk = false;
      if (p.away === "out") { const i = people.indexOf(p); if (i >= 0) people.splice(i, 1); p.el.remove(); return; }   // ไปพักอยู่นอกผัง = ไม่ต้องเดินออก
      p.away = ""; p.el.classList.remove("gone");
      setTag(p, "ออกกะ", "");
      goTo(p, "exit");
    });
    const list = CREW[sh].filter((t, i) => !(away && (i === 0 || (AWAY.drop[sh] || []).includes(t))));
    crewN = list.length;
    let ei = 0;
    list.forEach((type) => {
      const desk = !away && type === CREW[sh][0];
      const home = desk ? "desk" : IDLE[ei++];
      const at = animate ? "exit" : home;
      const p = spawn(type, NODES[at][0], NODES[at][1]);
      p.node = at; p.home = home; p.role = desk ? "desk" : "eng";
      p.baseTag = desk ? ADMIN_NAME[sh] : "";
      if (animate) goTo(p, home); else arrive(p);
      if (desk) setTag(p, p.baseTag, "");
    });
    noteSync();
    if (D) assignJobs();
  }
  // กระดาษบนโต๊ะ = ADMIN ไม่อยู่ช่วง AWAY หรือทุกคนไปประชุม
  const noteSync = () => { const n = $("moNote"); if (n) n.hidden = !(crewKey.endsWith("away") || brkOn === "meet"); };

  /* พัก (6 พ.ย. 2026 หน้างาน: "9.20 11.40 17.00 ให้ admin + engineer 1 คน ไป Break กลับมาเวลา 9.35 12.20 17.15")
   * ADMIN + ENGINEER ที่ว่าง 1 คน เดินออกประตู ป้าย BREAK · ENGINEER มีงานจริงอยู่ทุกคน = ไม่ดึงออก · ระหว่างพักไม่รับงาน (assignJobs ข้าม p.brk)
   * เปิดหน้ามากลางช่วงพัก = ซ่อนเลยไม่ต้องเดิน
   * พักรอบสอง (6 พ.ย. 2026 หน้างาน: "12.20-13.10 ENGINEER อีก2คนไป BREAK") = ENGINEER 2 คนที่ยังไม่ได้ไปรอบ 11:40 (p.ate) · ADMIN ไม่ไป
   *   เปิดหน้าหลัง 11:40 ไม่รู้ว่าใครไปแล้ว = เอา 2 คนท้ายรายชื่อ
   * ประชุม (6 พ.ย. 2026 หน้างาน: "ตอนบ่ายโมง ถึง 13.30 engineer ไป meeting แปะป้ายนั้นทิ้งไว้")
   * ทุกคนในกะ (ADMIN + ENGINEER ทุกคน มีงานอยู่ก็ไป) เดินออก ป้าย MEETING · โต๊ะมีกระดาษแปะ (noteSync) · ชนกับพักรอบสอง 13:00–13:10 = ประชุมชนะ คนที่อยู่ข้างนอกแล้วแค่เปลี่ยนป้าย */
  const BREAKS = [[9 * 60 + 20, 9 * 60 + 35], [11 * 60 + 40, 12 * 60 + 20], [12 * 60 + 20, 13 * 60 + 10, 2], [17 * 60, 17 * 60 + 15]];
  const MEET = [13 * 60, 13 * 60 + 30];
  let brkOn = null;   // null = ยังไม่เคยเช็ค · "" ปกติ · "b<ลำดับใน BREAKS>" พัก · "meet" ประชุม
  function breakSync() {
    const d = srvNow(), m = d.getHours() * 60 + d.getMinutes();
    const bi = BREAKS.findIndex(([a, b]) => m >= a && m < b);
    const on = m >= MEET[0] && m < MEET[1] ? "meet" : bi >= 0 ? "b" + bi : "";
    if (on === brkOn) return;
    const instant = brkOn === null;
    brkOn = on;
    noteSync();
    let go = [];
    if (on === "meet") go = people.filter((p) => p.role === "desk" || p.role === "eng");
    else if (on) {
      const eng = people.filter((p) => p.role === "eng" && (!p.job || p.brk));
      const n = BREAKS[bi][2];
      if (n) {   // ENGINEER ล้วน ไม่เอาคนที่ไปรอบก่อนแล้ว
        const known = eng.some((p) => p.ate);
        go = (known ? eng.filter((p) => !p.ate) : eng.slice(-n)).slice(0, n);
      } else {
        const free = eng.filter((p) => !p.brk), atBase = free.filter((p) => !p.wander && !p.path.length);
        go = people.filter((p) => p.role === "desk").concat((atBase.length ? atBase : free).slice(0, 1));
        if (bi === 1) go.forEach((p) => { if (p.role === "eng") p.ate = true; });
      }
    }
    // คนที่อยู่ข้างนอกแต่ไม่อยู่ในกลุ่มใหม่ = เดินกลับ
    people.filter((p) => p.brk && !go.includes(p)).forEach((p) => {
      p.brk = false; p.away = "";
      p.el.classList.remove("gone");
      setTag(p, p.baseTag || "", "");
      goTo(p, p.home);
    });
    go.forEach((p) => {
      setTag(p, on === "meet" ? "MEETING" : "BREAK", "");
      if (p.brk) return;   // ออกไปอยู่แล้ว แค่เปลี่ยนป้าย
      p.brk = true; p.job = null; p.wander = false;
      if (instant) {
        p.away = "out"; p.path = []; p.node = "exit"; p.x = NODES.exit[0]; p.y = NODES.exit[1]; place(p);
        p.el.classList.remove("sit", "walk"); p.el.classList.add("gone");
      } else { p.away = "leaving"; goTo(p, "exit"); }
    });
    if (D) assignJobs();
  }

  /* Production 1 ชื่อ = 1 คน (4 พ.ย. 2026) หน้างาน: "ถ้าชื่อเหมือนกันให้แสดงคนเดียว แล้วถ้าเครื่องไหนค่าขึ้นก็แปลว่า PRODUCTION เดินไปเครื่องนั้น" + "PRODUCTION AUTOMATION เขาดูทั้ง 1 2 เลย"
   * ตำแหน่งประจำ 4 ตำแหน่ง: COMMU · EOL 03 · EOL 04 · AUTO (ICT FCT AUTOMATION 2 คนเดียวเสมอ) · ชื่อซ้ำกันกี่ตำแหน่งก็รวมเป็นคนแรก ที่เหลือเดินออก
   * ยังไม่มีใครกรอกในกะนี้ = ภาพประกอบแบบเดิม ไม่มีป้าย คนฝั่ง AUTO เดินไปมา */
  const ROAM_X = 1052, PROD_LANE = COL2 + 294;
  const blockY = (id) => padYOf(BLOCKS.find((b) => b.id === id));
  const SPOTS = {
    COMMU: { x: COL2 + 310, y: 186, lane: PROD_LANE }, EOL3: { x: COL2 + 310, y: 666, lane: PROD_LANE }, EOL4: { x: COL2 + 310, y: 931, lane: PROD_LANE },
    AUTO2: { x: ROAM_X, y: A2Y(5), lane: ROAM_X }, FCT: { x: ROAM_X, y: blockY("FCT"), lane: ROAM_X }, ICT: { x: ROAM_X, y: blockY("ICT"), lane: ROAM_X },
  };
  const DUTY = { COMMU: ["COMMU"], EOL3: ["EOL3"], EOL4: ["EOL4"], AUTO: ["AUTO2", "FCT", "ICT"] };
  const SLOTS = Object.keys(DUTY);
  const prods = {};
  let roamer = null, roamUntil = 0, roamI = 0, roamDir = 1;
  function spawnProd() {
    SLOTS.forEach((slot, i) => {
      const home = slot === "AUTO" ? { x: ROAM_X, y: RIGHT[0][1], lane: ROAM_X } : SPOTS[slot];
      const p = spawn(i % 2 ? "p2" : "p1", home.x, home.y, "prod");
      p.role = slot === "AUTO" ? "prodroam" : "prod";
      p.slot = slot; p.spots = DUTY[slot]; p.spot = DUTY[slot][0]; p.homeX = home.x; p.homeY = home.y; p.lane = home.lane; p.queue = new Set(); p.moveAt = 0;
      prods[slot] = p;
    });
    roamer = prods.AUTO;
  }
  /* เครื่องหลับ = Production เดินออกประตูแล้วหายไป · เครื่องกลับมาเดิน = เดินกลับมาที่เดิม (3 พ.ย. 2026)
   * หน้างาน: "ถ้าเครื่องไหนหลับให้ทำให้ PRODUCTION เดินออกไปที่อื่นหรือเดินหายไป จนกว่าเครื่องจะกลับมารันค่อยเดินกลับมา"
   * คนที่ดูหลายเครื่องออกเมื่อหลับครบทุกเครื่องของเขา
   * ⚠ เดินตามทางเดินบนผัง ไม่เดินตัดเครื่อง · เปิดหน้ามาตอนหลับอยู่แล้ว = ไม่ต้องเดิน ซ่อนเลย · "ไม่มีข้อมูลสด" ไม่ถือว่าหลับ */
  const TO_DOOR = [[LX, BY], [LX, EXITY], [-50, EXITY]];
  function prodWay(p) {
    if (p.role === "prodroam") return [[ROAM_X, RIGHT[roamI][1]], [ROAM_X, BY], ...TO_DOOR];
    return [[p.homeX, p.homeY], [p.lane, p.homeY], [p.lane, BY], ...TO_DOOR];
  }
  function setAway(p, away, instant) {
    const cur = p.away || "";
    if (away ? cur === "leaving" || cur === "out" : cur === "" || cur === "back") return;
    const way = prodWay(p);
    p.fetchNext = false;
    if (instant) {
      const [x, y] = away ? way[way.length - 1] : way[0];
      p.away = away ? "out" : ""; p.path = []; p.x = x; p.y = y; place(p);
      p.el.classList.toggle("gone", away); p.el.classList.remove("walk");
      return;
    }
    // เริ่มจากจุดเลี้ยวที่ใกล้สุด — กลับใจกลางทางได้โดยไม่วิ่งย้อนไปต้นทาง
    let i = 0, best = Infinity;
    way.forEach(([x, y], k) => { const d = Math.hypot(x - p.x, y - p.y); if (d < best) { best = d; i = k; } });
    const list = away ? way.slice(i) : way.slice(0, i + 1).reverse();
    p.away = away ? "leaving" : "back";
    p.el.classList.remove("gone");
    p.path = list.map(([x, y]) => ({ x, y }));
    p.el.classList.add("walk");
  }
  let prodReady = false;
  const prodSeen = {};
  const spotAsleep = (id) => blockAsleep(BLOCKS.find((b) => b.id === id));
  // ยอดกะนี้ที่เห็นบนผัง · ลดลงตอนขึ้นกะใหม่ ไม่นับเป็นค่าขึ้น
  const spotVal = (id) => { if (id === "AUTO2") { const c = a2Cnt("shift"); return c.ok + c.ng; } const m = mcOf(id); return m && m.count ? m.count.shift.ok + m.count.shift.ng : 0; };
  const spotLast = (id) => { if (id === "AUTO2") return (D.lineLast || {}).A2 || ""; const m = mcOf(id); return (m && m.last) || ""; };
  function setSpot(p, id) { const s = SPOTS[id]; p.spot = id; p.homeX = s.x; p.homeY = s.y; p.lane = s.lane; }
  function prodWalk(p, id) {
    const s = SPOTS[id], from = p.x > A2X ? ROAM_X : PROD_LANE;   // ดูจากตำแหน่งจริง
    // เข้าทางเดินก่อนเสมอ ข้ามฝั่งไปตามทางเดินล่าง ไม่เดินตัดเครื่อง
    p.path = (from === s.lane ? [[from, p.y], [from, s.y], [s.x, s.y]] : [[from, p.y], [from, BY], [s.lane, BY], [s.lane, s.y], [s.x, s.y]]).map(([x, y]) => ({ x, y }));
    setSpot(p, id); p.moveAt = Date.now();
    p.el.classList.add("walk");
  }
  function prodSync() {
    if (!D || !roamer) return;
    const n = D.prodNames || {}, owner = {}, duty = {};
    SLOTS.forEach((slot) => {
      const nm = n[slot], first = nm ? (owner[nm] = owner[nm] || slot) : slot;
      duty[first] = (duty[first] || []).concat(DUTY[slot]);
    });
    const risen = Object.keys(SPOTS).filter((id) => { const v = spotVal(id), up = prodSeen[id] != null && v > prodSeen[id]; prodSeen[id] = v; return up; });
    SLOTS.forEach((slot) => {
      const p = prods[slot], spots = duty[slot] || [], nm = spots.length ? n[slot] : "";
      p.spots = spots;
      if (!p.fetch) setTag(p, nm || "", "");
      if (p.role === "prodroam" && nm) p.spot = "";     // เพิ่งมีคนกรอก = เลิกเดินเล่น ไปยืนที่เครื่อง
      p.role = slot === "AUTO" && !nm ? "prodroam" : "prod";
      if (!p.fetch) setAway(p, !spots.length || spots.every(spotAsleep), !prodReady);
      if (!spots.length || p.role === "prodroam") { p.queue.clear(); return; }
      if (!prodReady || !spots.includes(p.spot)) {
        const best = spots.slice().sort((a, b) => String(spotLast(b)).localeCompare(String(spotLast(a))))[0];
        if (!prodReady) { setSpot(p, best); if (!p.away) { p.x = p.homeX; p.y = p.homeY; place(p); } }
        else if (p.away) setSpot(p, best);      // ยังอยู่นอกผัง = กลับมาที่จุดใหม่เลย
        else p.queue.add(best);
      }
      risen.filter((id) => spots.includes(id) && id !== p.spot).forEach((id) => p.queue.add(id));
    });
    prodReady = true;
  }
  /* ทุก 1 วิ: เดินไปเครื่องที่ค่าขึ้น · อยู่จุดเดิมอย่างน้อย PROD_DWELL ไม่ให้เดินสลับรัว · เครื่องที่ยืนอยู่หลับแต่เครื่องอื่นเดิน = ย้ายไป */
  const PROD_DWELL = 20e3;
  function prodStep() {
    if (!D || !prodReady) return;
    SLOTS.forEach((slot) => {
      const p = prods[slot];
      if (p.role === "prodroam" || !p.spots.length || p.away || p.fetch || p.path.length || Date.now() - p.moveAt < PROD_DWELL) return;
      let next = [...p.queue].find((id) => p.spots.includes(id) && id !== p.spot && !spotAsleep(id));
      p.queue.clear();
      if (!next && spotAsleep(p.spot)) next = p.spots.find((id) => !spotAsleep(id));
      if (!next && (p.x !== p.homeX || p.y !== p.homeY)) next = p.spot;   // เดินกลับเข้าผังมาคนละจุดกับที่ได้รับมอบ
      if (next) prodWalk(p, next);
    });
  }
  function stepRoam(now) {
    if (roamer.role !== "prodroam" || roamer.away || roamer.path.length || now < roamUntil) return;
    if (roamUntil && !roamer.waiting) { roamer.waiting = true; roamUntil = now + 1800 + Math.random() * 3500; pose(roamer, "left"); return; }
    roamer.waiting = false; roamUntil = 1;
    roamI += roamDir;
    if (roamI >= RIGHT.length || roamI < 0) { roamDir = -roamDir; roamI += 2 * roamDir; }
    roamer.path = [{ x: ROAM_X, y: RIGHT[roamI][1] }];
    roamer.el.classList.add("walk");
  }

  let lastT = 0;
  function frame(t) {
    const dt = Math.min(.1, (t - lastT) / 1000 || 0);
    lastT = t;
    people.slice().forEach((p) => {
      if (!p.path.length) return;
      let left = SPEED * dt;
      while (left > 0 && p.path.length) {
        const q = p.path[0], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
        if (Math.abs(dx) > Math.abs(dy)) pose(p, dx < 0 ? "left" : "right"); else if (d > .01) pose(p, dy < 0 ? "back" : "front");
        if (d <= left) {
          p.x = q.x; p.y = q.y; left -= d;
          if (q.n) p.node = q.n;
          p.path.shift();
        } else { p.x += dx / d * left; p.y += dy / d * left; left = 0; }
      }
      place(p);
      if (!p.path.length) { arrive(p); return; }
      p.ft += dt;
      const fi = Math.floor(p.ft / FRAME_SEC) % 4;
      if (fi !== p.fi) { p.fi = fi; setCol(p, 1 + fi); }
    });
    if (roamer) stepRoam(t);
    requestAnimationFrame(frame);
  }
  // คนยืนนิ่งหันซ้ายขวาบ้าง ไม่ให้เหมือนรูปปั้น
  setInterval(() => {
    const idle = people.filter((p) => !p.path.length && !p.el.classList.contains("sit") && !p.job && !p.wander && !p.fetch && !p.away && p.role !== "prodroam");
    if (!idle.length || REDUCED) return;
    const p = idle[Math.floor(Math.random() * idle.length)];
    pose(p, ["front", "left", "right", "back"][Math.floor(Math.random() * 4)]);
  }, 4200);

  /* ช่างว่างเดินดูเครื่องในไลน์ (2 พ.ย. 2026) — หน้างาน: "ให้ ENGINEER เดินเล่นได้ สุ่มเดินดูเครื่องใน LINE จะได้ไม่อยู่เฉย ๆ จนไม่มีสีสัน"
   * เป็นภาพประกอบ ไม่ใช่งานจริง: ไม่มีป้าย ไม่ขึ้นในแผงงาน จุดยืนไม่ติดสีเหลือง · งานจริงเข้ามาเมื่อไร assignJobs แย่งไปทันที */
  /* ทุกเครื่องหยุด = ไม่มีอะไรให้เดินดู ช่างกลับมาอยู่ Base (3 พ.ย. 2026 หน้างาน: "ENGINEER ถ้าเครื่องไม่รันทั้งหมดให้มาอยู่ที่ ENGINEER BASE")
   * รวมคนที่มีงาน Setup ด้วย (หน้างานยืนยัน "ก็กลับเลยก็ได้") งานยังขึ้นในแผงงานตอนนี้ เครื่องกลับมาเดินแล้วค่อยเดินกลับไปทำต่อ · "ไม่มีข้อมูลสด" ไม่นับว่าหยุด
   * ⚠ ยกเว้นคนที่เปิดใบ Daily/PM อยู่จริง — ยังเดินไปเครื่องนั้น (16 พ.ย. 2026 · ดู assignJobs) */
  let allDown = false;
  function recallWander() {
    people.filter((p) => p.role === "eng" && p.wander && !p.job).forEach((p) => { p.wander = false; goTo(p, p.home); });
  }
  function wanderTick() {
    if (allDown) { recallWander(); return; }
    if (REDUCED) return;
    const now = Date.now(), eng = people.filter((p) => p.role === "eng" && !p.brk);
    const pads = Object.keys(NODES).filter((k) => k.startsWith("p_"));
    const pick = () => pads[Math.floor(Math.random() * pads.length)];
    eng.forEach((p) => {
      if (p.job || !p.wander || p.path.length || now < (p.wanderUntil || 0)) return;
      if (Math.random() < .55) { p.wanderUntil = 0; goTo(p, pick()); }
      else { p.wander = false; goTo(p, p.home); }
    });
    // เหลือคนอยู่ Base เสมอ อย่างน้อย 1 คนนอกจากคนนั่งโต๊ะ — "ENGINEER จะอยู่ BASE เป็นหลัก"
    const limit = Math.max(1, eng.length - 1);
    const out = eng.filter((p) => p.wander || p.job).length;
    if (out >= limit || Math.random() > .3) return;
    const free = eng.filter((p) => !p.job && !p.wander && !p.path.length);
    if (!free.length) return;
    const p = free[Math.floor(Math.random() * free.length)];
    p.wander = true; p.wanderUntil = 0;
    goTo(p, pick());
  }
  setInterval(wanderTick, 3000);

  /* COMMU มีงานเข้าหลังหลับ = Production ของ COMMU เดินมาเอางานที่ EOL ไปเข้า COMMU (2 พ.ย. 2026)
   * หน้างาน: "ถ้ามีการเข้างานหลังหลับ COMMU ให้ PRODUCTION COMMU เดินมาเอางานที่ EOL ไป COMMU"
   * ตัวจับ = COMMU จากหยุดเป็นเดินใน Serial_data · ไปหา EOL ที่ออกชิ้นล่าสุด */
  const FETCH_X = COL2 + 294;
  function startFetch() {
    const p = SLOTS.map((k) => prods[k]).find((x) => x.spots.includes("COMMU") && x.lane === FETCH_X);   // คนที่ดู COMMU อยู่
    if (!p || p.fetch || REDUCED) return;
    if (p.away) { p.fetchNext = true; return; }   // ยังเดินกลับมาไม่ถึง = ถึงที่แล้วค่อยไปเอางาน
    const e3 = mcOf("EOL3"), e4 = mcOf("EOL4");
    const toY = (e3 && e4 && e4.last > e3.last) ? 868 : 602;   // เหนือคน Production ของ EOL ตัวนั้น
    p.fetch = 1; p.home0 = [p.x, p.y];
    setTag(p, "ไปเอางานที่ EOL", "fetch");
    p.path = [{ x: FETCH_X, y: p.y }, { x: FETCH_X, y: toY }];
    p.el.classList.add("walk");
  }
  function fetchStep(p) {
    if (p.fetch === 1) {
      p.fetch = 2; pose(p, "front");
      setTimeout(() => {
        p.fetch = 3; p.el.classList.add("carry", "walk");
        setTag(p, "เอางาน EOL → COMMU", "fetch");
        p.path = [{ x: FETCH_X, y: p.home0[1] }, { x: p.home0[0], y: p.home0[1] }];
      }, 1800);
    } else if (p.fetch === 3) {
      p.fetch = 0; p.el.classList.remove("carry");
      setTag(p, "", ""); pose(p, "front");
      prodSync();                         // ระหว่างยกงาน COMMU อาจหลับไปแล้ว
    }
  }

  /* ---------- ข้อมูล ---------- */
  let D = null, SETUP = [], CFG = null, OEE = null, skew = 0, loadErr = "", oeeAt = 0;
  const SHIFT_TXT = { A: "กะเช้า 07:00–19:00", C: "กะดึก 19:00–07:00" };
  const LOSS = { BREAKDOWN: "เครื่องเสีย", UNKNOWN: "ติดขัด / ไม่ทราบ", WAITMAT: "รอวัตถุดิบ", CHANGEOVER: "เปลี่ยนรุ่น", PLANSTOP: "หยุดตามแผน", NOLOAD: "ไม่มีงานเข้า" };
  const ST_TH = { req: "รอ ENGINEER รับงาน", setting: "กำลัง Setup", confirm: "รอตรวจรับ", running: "กำลังผลิต", after: "รอ ENGINEER เช็คหลังใช้", approve: "รออนุมัติ", done: "จบแล้ว", cancelled: "ยกเลิก" };
  const LINE_TH = { A1: "Automation 1", A2: "Automation 2", EOL3: "EOL 3", EOL4: "EOL 4", COMMU: "Communication and Final" };
  const LINE_BLOCKS = (L) => BLOCKS.filter((b) => b.line === L);
  const blocksOfStop = (s) => (s.machine !== "*" && BY_CODE[s.machine] ? [BY_CODE[s.machine]] : LINE_BLOCKS(s.line));
  const mcOf = (code) => (D ? D.machines.find((m) => m.code === code) : null);

  async function getJson(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  }
  let loading = false, again = false;
  let MODEL_ALARM = null;                 // ICT รันรุ่นไม่ตรงใบ Setup (4 พ.ย. 2026)
  async function load() {
    if (loading) { again = true; return; }
    loading = true;
    try {
      const [m, s, c, t] = await Promise.all([getJson("/api/monitor?zone=AUTOMATION"), getJson("/api/setup/reqs?zone=AUTOMATION"), getJson("/api/setup/config?zone=AUTOMATION"), getJson("/api/setup/tech?zone=AUTOMATION").catch(() => null)]);
      if (!m.ok) throw new Error(m.error || "");
      D = m; SETUP = s; CFG = c; loadErr = "";
      MODEL_ALARM = (t && t.modelAlarm) || null;
      skew = new Date(m.now).getTime() - Date.now();
      if (Date.now() - oeeAt > 120e3) {       // OEE คำนวณหนักกว่าอย่างอื่น — ไม่ต้องตามทุก event
        oeeAt = Date.now();
        getJson(`/api/oee-board?from=${m.shift.day}`).then((o) => { if (o.ok) { OEE = o; renderSide(); } }).catch(() => { oeeAt = 0; });
      }
      allDown = BLOCKS.every(blockAsleep);   // ต้องรู้ก่อนแจกงาน ไม่งั้นเปิดหน้าตอนทุกเครื่องหยุด ช่างจะออกไปแล้วเดินกลับ
      assignJobs();
      renderMap();
    } catch { loadErr = "ติดต่อเซิร์ฟเวอร์ไม่ได้ — ภาพนี้เป็นข้อมูลล่าสุดที่อ่านได้ กำลังลองใหม่"; }
    renderSide();
    loading = false;
    if (again) { again = false; load(); }
  }

  /* งานที่ต้องมีคนอยู่หน้าเครื่องตอนนี้ — Setup มาก่อน แล้วค่อยใบที่เปิดอยู่ */
  function jobsNow() {
    const out = [], seen = new Set();
    SETUP.forEach((r) => {
      if (r.status !== "setting" && r.status !== "after") return;
      const b = BY_SETUP[r.machine];
      if (!b) return;
      const after = r.status === "after", p = r.people || {};
      const key = "s" + r.id;
      out.push({ key, kind: "setup", block: b, label: after ? "เช็คหลังใช้" : "SETUP", who: after ? "" : p.acceptBy || "", since: (r.times || {})[after ? "endAt" : "acceptAt"] || "", machine: r.machine, model: (r.prod || {}).toModel || "" });
      seen.add(b.id);
    });
    ((D && D.working) || []).forEach((w) => {
      const b = BY_CODE[w.machine];
      if (!b) return;
      // คนเปิดใบของเครื่องที่มีงาน Setup อยู่ = ยังเป็นคนเดียวกันได้ แต่นับแยกงาน (AUTOMATION 2 มีหลายสถานี)
      out.push({ key: `w${w.kind}${w.machine}${w.name}`, kind: w.kind, block: b, label: w.kind === "pm" ? "PM" : "DAILY", who: w.name, since: w.since, machine: w.machine, sub: b.codes.length > 1 ? (mcOf(w.machine) || {}).name : "" });
    });
    return out;
  }
  function assignJobs() {
    /* ทุกเครื่องหยุด (allDown) = กลับ Base ทุกคน ยกเว้นคนที่ "เปิดใบ Daily/PM อยู่จริง" (16 พ.ย. 2026)
     * หน้างาน: "ทำไมมีคนเช็คเครื่องแต่ไม่มี ENGINEER ออกไป" — ใบที่เปิดอยู่คือหลักฐานว่ามีคนยืนที่เครื่องนั้นจริง
     * (เช้าวันนั้นไฟล์นับชิ้นบนไดรฟ์กลางค้าง ทุกเครื่องขึ้นหยุดหมด ทั้งที่ไลน์เดินและมีคนเช็ค DISPENSE อยู่)
     * Setup ยังกลับ Base ตามกติกา 3 พ.ย. เดิม — หน้างานสั่งเฉพาะ Daily/PM */
    const all = jobsNow();
    const jobs = allDown ? all.filter((j) => j.kind === "daily" || j.kind === "pm") : all, keys = new Set(jobs.map((j) => j.key));
    const eng = people.filter((p) => p.role === "eng" && !p.brk);
    eng.forEach((p) => {
      if (p.job && !keys.has(p.job.key)) { p.job = null; p.wander = false; setTag(p, "", ""); goTo(p, p.home); }
    });
    const taken = new Set(eng.filter((p) => p.job).map((p) => p.job.key));
    jobs.filter((j) => !taken.has(j.key)).forEach((j) => {
      const free = eng.filter((p) => !p.job);
      if (!free.length) { j.queued = true; return; }
      const dest = NODES[padKeyOf(j)];
      free.sort((a, b) => Math.hypot(a.x - dest[0], a.y - dest[1]) - Math.hypot(b.x - dest[0], b.y - dest[1]));
      free[0].job = j; free[0].wander = false;
    });
    // คนละงานในเครื่องเดียว (AUTOMATION 2) ยืนเรียงกันลงมา ไม่ซ้อนทับ
    const perBlock = {};
    eng.filter((p) => p.job).forEach((p) => {
      const j = jobs.find((x) => x.key === p.job.key) || p.job;
      const dest = padKeyOf(j);
      const i = (perBlock[dest] = (perBlock[dest] || 0) + 1) - 1;   // งานจุดเดียวกัน ยืนเรียงกัน ไม่ซ้อนทับ
      const off = [i * 40, 0];
      if (p.jobDest !== dest + i || !p.job.started) {
        p.jobDest = dest + i; j.started = true;
        p.job = j;
        goTo(p, dest, i ? off : null);
      } else p.job = Object.assign(j, { started: true });
      setTag(p, j.who ? `${j.who} · ${j.label}` : j.label, j.kind);
    });
    Object.keys(NODES).filter((k) => k.startsWith("p_")).forEach((k) => { const pad = $("pad_" + k); if (pad) pad.classList.toggle("on", eng.some((p) => p.job && padKeyOf(p.job) === k)); });
    eng.filter((p) => !p.job).forEach((p) => { p.jobDest = ""; });
  }

  function modelOf(b) {
    const key = b.setup || b.modelOf;
    const cur = key && CFG && CFG.current ? CFG.current[key] : null;
    return cur ? { from: cur.model || "", to: cur.changingTo || "" } : { from: "", to: "" };
  }
  const modelTxt = (m) => (m.to && m.from && m.to !== m.from ? `${m.from} ---> ${m.to}` : m.to || m.from || "");

  function blockState(b) {
    const ms = b.codes.map(mcOf).filter(Boolean);
    const stops = (D.stops || []).filter((s) => s.active && stopInBlock(s, b));
    const real = stops.filter((s) => s.loss !== "PLANSTOP");
    const run = ms.some((m) => m.run === true);
    const unknown = !run && ms.length > 0 && ms.every((m) => m.run === null);   // Automation 1 — log ไม่สด
    // รู้แน่ว่าเครื่องไม่เดินจากงาน Setup ที่กำลังทำ/รอเช็คหลังใช้อยู่ ถึงไม่มี log สดก็จางได้
    const setupBusy = !!b.setup && SETUP.some((r) => r.machine === b.setup && (r.status === "setting" || r.status === "after"));
    return { ms, stops, real, plan: stops.length && !real.length, run, unknown: unknown && !setupBusy };
  }
  // เครื่องหลับ = หยุด / Line Stop / หยุดตามแผน · "ไม่มีข้อมูลสด" ไม่นับ — กติกาเดียวกับ .sleep ใน renderMap
  function blockAsleep(b) { const st = blockState(b); return st.real.length > 0 || !!st.plan || (!st.run && !st.unknown); }
  let prevCommuRun = null;
  function renderMap() {
    if (!D) return;
    let nRun = 0, nSleep = 0, nLs = 0, nUnk = 0;
    const jobs = jobsNow();
    BLOCKS.forEach((b) => {
      const el = $("mc_" + b.id), st = blockState(b);
      const stop = st.real.length > 0, sleep = stop || st.plan || (!st.run && !st.unknown);
      const noLive = !sleep && st.unknown;
      el.classList.toggle("nolive", noLive);
      el.classList.toggle("stop", stop);
      el.classList.toggle("sleep", sleep);
      if (sleep) nSleep++; else if (noLive) nUnk++; else nRun++;
      if (stop) nLs++;
      const kinds = [...new Set(jobs.filter((j) => j.block === b).map((j) => j.kind))];
      el.querySelector(".mo-badges").innerHTML =
        (stop ? `<span class="mo-b ls">LINE STOP</span>` : st.plan ? `<span class="mo-b plan">หยุดตามแผน</span>` : "")
        + kinds.map((k) => `<span class="mo-b ${k}">${k === "setup" ? "SETUP" : k.toUpperCase()}</span>`).join("");
      const pips = (list) => {
        const dDone = list.filter((m) => m.daily.done).length, dNg = list.some((m) => m.daily.ng);
        const pmDue = list.filter((m) => m.pm.due), pmDone = pmDue.filter((m) => m.pm.state === "done").length;
        return `<span class="mo-pip ${dNg ? "ng" : dDone === list.length ? "ok" : dDone ? "part" : ""}">D</span>`
          + (pmDue.length ? `<span class="mo-pip ${pmDone === pmDue.length ? "ok" : pmDue.some((m) => m.pm.state !== "todo") ? "part" : ""}">P</span>` : "");
      };
      if (b.id === "AUTO2") {
        // แยกรายสถานี จะได้เห็นว่าสถานีไหนค้าง + สถานีไหนมีคนทำอยู่
        st.ms.forEach((m) => {
          const row = $("st_" + m.code);
          row.querySelector("b").textContent = m.name;
          row.querySelector(".mo-pips").innerHTML = pips([m]);
          row.classList.toggle("job", jobs.some((j) => j.machine === m.code));
          // ข้อมูลสดรายสถานี — สถานีที่ไม่มีชิ้นเข้าจางเฉพาะแถวนั้น (ทั้งก้อนหยุดอยู่แล้วให้ .sleep ของก้อนจัดการ)
          row.classList.toggle("idle", m.live && m.run === false);
          // OK-NG separation = จุดคัดของเสีย ไม่มีข้อมูลของตัวเอง โชว์ PASS / FAIL ของ BAD PART กะนี้ หน้าตาเดียวกับแถวอื่น (หน้างาน 3 พ.ย. 2026: "BAD PART ก็เป็น FAIL เหมือนอันอื่นสิ")
          const rc = m.code === BAD_ROW ? a2Cnt("shift") : m.count && m.count.shift;
          row.querySelector(".mo-stcnt").innerHTML = rc ? `<b>${rc.ok}</b>${rc.ng ? ` <i>NG ${rc.ng}</i>` : ""}` : "";
        });
        const hp = el.querySelector(".mo-a2head .mo-pips");
        if (hp) hp.innerHTML = "";
      } else el.querySelector(".mo-pips").innerHTML = pips(st.ms);
      const cntEl = el.querySelector(".mo-count"), cnt = st.ms[0] && st.ms[0].count;
      if (cntEl) {
        cntEl.hidden = !cnt;
        if (cnt) cntEl.innerHTML = `กะนี้ <b>${cnt.shift.ok}</b> ชิ้น${cnt.shift.ng ? ` · NG <b class="ng">${cnt.shift.ng}</b>` : ""}`;
      }
      const mdl = modelOf(b), plate = el.querySelector(".mo-model"), changing = !!mdl.to && mdl.to !== mdl.from;
      plate.classList.toggle("chg", changing);
      // ป้ายแคบกว่าข้อความเต็ม — ตอนเปลี่ยนรุ่นขึ้น 2 บรรทัด: รุ่นเดิม / ---> รุ่นใหม่ ลูกศรต้องนำหน้ารุ่นใหม่ (เดิมต่อท้ายรุ่นเดิม ชี้ออกขวาไม่ได้ชี้รุ่นใหม่)
      plate.innerHTML = changing && mdl.from ? `<span>${esc(mdl.from)}</span><span><i class="mo-arr">---&gt;</i>${esc(mdl.to)}</span>` : `<span>${esc(mdl.to || mdl.from || "Model —")}</span>`;
      el.setAttribute("aria-label", `${b.label}: ${stop ? "Line Stop" : sleep ? "หยุด" : noLive ? "ไม่มีข้อมูลสด" : "เดินอยู่"}${modelTxt(mdl) ? " · Model " + modelTxt(mdl) : ""}`);
    });
    if (allDown) recallWander();
    prodSync();
    const commuRun = blockState(BLOCKS.find((b) => b.id === "COMMU")).run;
    if (prevCommuRun === false && commuRun) startFetch();
    prevCommuRun = commuRun;
    $("moRun").textContent = nRun; $("moSleep").textContent = nSleep; $("moLsN").textContent = nLs; $("moUnk").textContent = nUnk;
    // Alarm ที่โต๊ะ: ใบขอ Setup ที่ยังไม่มีคนรับ + Line Stop ที่ยังหยุดอยู่
    const reqN = SETUP.filter((r) => r.status === "req").length;
    const lsN = (D.stops || []).filter((s) => s.active && s.loss !== "PLANSTOP").length;
    const total = reqN + lsN + (MODEL_ALARM ? 1 : 0);
    const ictEl = $("mc_ICT");
    if (ictEl) ictEl.classList.toggle("model-alarm", !!MODEL_ALARM);
    $("moAlarm").classList.toggle("on", total > 0);
    $("moAlarmTxt").textContent = total ? `งานเข้า ${total}` : "";
  }

  /* สีแบ่งประเภท (3 พ.ย. 2026 หน้างาน: "ใส่สีแบ่งประเภทได้ไหม ... เป็นโทนเดียวกันดูข้อมูลยาก") — ดูกติกาใน docs/monitor.md
   * จุดสีไลน์ใช้ชุดเดียวกับหน้า OEE · ระดับ OEE ใช้เกณฑ์เดียวกับหน้า OEE (≥85 · 65–85 · <65) */
  const lineDot = (code) => `<i class="mo-ld l-${esc(code)}" aria-hidden="true"></i>`;
  const oeeBand = (v) => (v == null ? "" : v >= 85 ? "mo-hi" : v >= 65 ? "mo-mid" : "mo-lo");
  function renderSide() {
    const side = $("moSide");
    if (!D) { side.innerHTML = loadErr ? `<p class="mo-err">${esc(loadErr)}</p>` : `<p class="mo-loading">กำลังโหลด…</p>`; return; }
    const keep = side.scrollTop;
    const jobs = jobsNow();
    const reqs = SETUP.filter((r) => r.status === "req");
    const row = (blockId, inner, hot) => `<li><button type="button" class="mo-row${hot ? " hot" : ""}" data-block="${esc(blockId)}">${inner}</button></li>`;
    const alarmRow = MODEL_ALARM ? [row("ICT", `<span class="mo-kind ls">MODEL ไม่ตรง</span><b>ICT</b> เครื่องรัน ${esc(MODEL_ALARM.running)}<small>ใบ Setup #${esc(MODEL_ALARM.id)} ขอ ${esc(MODEL_ALARM.expect)} · ชิ้นล่าสุด ${hm(MODEL_ALARM.last)}</small>`, true)] : [];
    const workRows = alarmRow.concat(reqs.map((r) => row((BY_SETUP[r.machine] || {}).id || "", `<span class="mo-kind req">งานเข้า</span><b>${esc((BY_SETUP[r.machine] || {}).label || r.machine)}</b> ขอ Setup<small class="mo-arrow">${esc(modelTxt({ from: (r.prod || {}).fromModel || "", to: (r.prod || {}).toModel || "" }))}</small><small>${esc((r.people || {}).reqBy || "")} · ${hm((r.times || {}).reqAt)} · <span>รอ ENGINEER รับงาน</span></small>`, true)))
      .concat((D.stops || []).filter((s) => s.active && s.loss !== "PLANSTOP").map((s) => {
        const b = blocksOfStop(s)[0], where = s.machine === "*" ? (LINE_TH[s.line] || s.line) : (mcOf(s.machine) || {}).name || s.station;
        return row(b ? b.id : "", `<span class="mo-kind ls">LINE STOP</span><b>${esc(where)}</b> ${esc(LOSS[s.loss] || s.loss)}<small>ตั้งแต่ ${hm(s.start)}${s.issue ? " · " + esc(s.issue) : ""}${s.by ? " · " + esc(s.by) : ""}</small>`, true);
      }))
      .concat(jobs.map((j) => row(j.block.id, `<span class="mo-kind ${j.kind}">${esc(j.label)}</span><b>${esc(j.block.label)}</b>${j.sub ? " · " + esc(j.sub) : ""}${j.kind === "setup" && modelTxt(modelOf(j.block)) ? `<small class="mo-arrow">${esc(modelTxt(modelOf(j.block)))}</small>` : ""}<small>${j.who ? esc(j.who) : "<span>รอ ENGINEER</span>"}${j.since ? " · ตั้งแต่ " + hm(j.since) : ""}${j.queued ? " · <span>ENGINEER ออกไปครบทุกคนแล้ว</span>" : ""}</small>`, false)));

    const stops = (D.stops || []).slice().sort((a, b) => (a.start < b.start ? 1 : -1));
    const lsRows = stops.map((s) => {
      const b = blocksOfStop(s)[0], where = s.machine === "*" ? (LINE_TH[s.line] || s.line) : (mcOf(s.machine) || {}).name || s.station;
      const hot = s.active && s.loss !== "PLANSTOP";
      return row(b ? b.id : "", `${hot ? `<span class="mo-kind ls">ยังหยุด</span>` : ""}<b>${esc(where)}</b> ${esc(LOSS[s.loss] || s.loss)}<small>${hm(s.start)}${s.end ? "–" + hm(s.end) : s.active ? " – ตอนนี้" : " · ไม่ได้ใส่เวลาจบ"}${s.issue ? " · " + esc(s.issue) : ""}${s.by ? " · " + esc(s.by) : ""}</small>`, hot);
    });

    const ms = D.machines, dDone = ms.filter((m) => m.daily.done).length;
    const pmDue = ms.filter((m) => m.pm.due), pmDone = pmDue.filter((m) => m.pm.state === "done").length;
    const chip = (m, kind) => { const id = (BY_CODE[m.code] || {}).id || ""; return `<button type="button" class="mo-chip ${kind}" data-block="${esc(id === "AUTO2" ? "st:" + m.code : id)}">${esc(m.name)}</button>`; };
    const dTodo = ms.filter((m) => !m.daily.done), pTodo = pmDue.filter((m) => m.pm.state !== "done");

    const oeeRows = OEE && OEE.lines ? OEE.lines.map((l) => `<tr><td>${lineDot(l.code)}${esc(l.name)}</td><td class="v ${oeeBand(l.sum && l.sum.oee)}">${l.sum && l.sum.oee != null ? l.sum.oee + "%" : "—"}</td><td>${l.sum ? `<span class="mo-okv">ดี ${l.sum.good}</span>` : ""}</td></tr>`).join("") : "";

    const cntRows = ["ICT", "FCT", COUNT_OF_A2, "EOL3", "EOL4", "COMMU"].map((c) => {   // เรียงตามไลน์เดียวกับตาราง OEE ด้านล่าง
      const m = mcOf(c);
      if (!m || !m.count) return "";
      const isA2 = c === COUNT_OF_A2, sh = isA2 ? a2Cnt("shift") : m.count.shift, dy = isA2 ? a2Cnt("day") : m.count.day;
      return `<tr><td>${lineDot(m.line)}${isA2 ? "AUTOMATION 2" : esc(m.name)}<small class="mo-sub">ล่าสุด ${dmHm(m.last)}</small></td><td class="v mo-okv">${sh.ok}</td><td><span class="${sh.ng ? "mo-ngv" : "mo-zero"}">NG ${sh.ng}</span><small class="mo-sub">วันนี้ ${dy.ok}</small></td></tr>`;
    }).join("");
    side.innerHTML = `${loadErr ? `<p class="mo-err">${esc(loadErr)}</p>` : ""}
      <section><h2 class="k-work">งานตอนนี้ <small>${workRows.length ? workRows.length + " งาน" : ""}</small></h2>${workRows.length ? `<ul class="mo-list">${workRows.join("")}</ul>` : `<p class="mo-none">ไม่มีงานค้าง ENGINEER อยู่ที่ Base</p>`}</section>
      <section><h2 class="k-daily">Daily วันนี้ <small>${dDone}/${ms.length}</small></h2><div class="mo-bar daily"><i style="width:${ms.length ? (dDone / ms.length) * 100 : 0}%"></i></div>${dTodo.length ? `<div class="mo-chips">${dTodo.map((m) => chip(m, "daily")).join("")}</div>` : `<p class="mo-none">เช็คครบทุกเครื่องแล้ว</p>`}</section>
      <section><h2 class="k-pm">PM เดือนนี้ <small>${pmDone}/${pmDue.length}</small></h2><div class="mo-bar pm"><i style="width:${pmDue.length ? (pmDone / pmDue.length) * 100 : 0}%"></i></div>${pTodo.length ? `<div class="mo-chips">${pTodo.map((m) => chip(m, "pm")).join("")}</div>` : `<p class="mo-none">ทำครบแล้ว</p>`}</section>
      ${cntRows ? `<section><h2 class="k-count">นับชิ้นสด <small>${esc(SHIFT_TXT[D.shift.key].split(" ")[0])}</small></h2><table class="mo-oee"><tbody>${cntRows}</tbody></table></section>` : ""}
      ${oeeRows ? `<section><h2 class="k-oee">OEE วันนี้</h2><table class="mo-oee"><tbody>${oeeRows}</tbody></table></section>` : ""}
      <section><h2 class="k-ls">Line Stop วันนี้ <small>${stops.length ? stops.length + " รายการ" : ""}</small></h2>${lsRows.length ? `<ul class="mo-list">${lsRows.join("")}</ul>` : `<p class="mo-none">ยังไม่มีการแจ้งหยุดไลน์</p>`}</section>
      <section><p class="mo-age">นับสดจาก Serial_data ทุกไลน์ ไม่มีชิ้นเกิน 5 นาที = หยุด · ICT เกิน 15 นาที เพราะเทสรอบละ 18 ชิ้น · CONVEYOR FLIP MILLING UNLOAD ไม่มีไฟล์ของตัวเอง ใช้จังหวะของ FCT${D.logs && D.logs.lastScan ? ` · ดูด log ล่าสุด ${esc(D.logs.lastScan.slice(11))}` : ""}</p></section>`;
    side.scrollTop = keep;
    side.querySelectorAll("[data-block]").forEach((el) => {
      const b = blockById(el.dataset.block);
      if (b) el.onclick = () => openCard(b); else el.disabled = true;
    });
    // ข้อมูลใหม่มาตอนเปิดหน้าต่างเครื่องค้างอยู่ — วาดเนื้อหาในหน้าต่างใหม่ด้วย
    if (openBlock.id && dlg.open) {
      const top = dlg.scrollTop;
      fillCard(blockById(openBlock.id));
      dlg.scrollTop = top;
    }
  }

  /* ---------- กดเครื่อง: Daily · PM · Setup · Model · OEE ---------- */
  const openBlock = { id: "" };
  function dailyCell(m) {
    const d = m.daily;
    if (!d.done) return `<span class="mo-st no">ยังไม่เช็ค</span>`;
    return `<span class="mo-st ${d.ng ? "no" : "ok"}">${d.ng ? "เช็คแล้ว · มี NG" : "เช็คแล้ว"}</span><small>${esc(d.by)}${d.at ? " · " + hm(d.at) : ""}${d.approved ? " · อนุมัติ " + esc(d.approved) : ""}</small>`;
  }
  function pmCell(m) {
    const p = m.pm;
    if (!p.due) return `<span class="mo-st off">เดือนนี้ไม่มีรอบ</span>`;
    if (p.state === "todo") return `<span class="mo-st no">ยังไม่ทำ</span><small>${p.total} ข้อ</small>`;
    return `<span class="mo-st ${p.state === "done" ? "ok" : "mid"}">${p.state === "done" ? "ทำแล้ว" : "ทำบางส่วน"}</span><small>${p.done}/${p.total} ข้อ${p.by ? " · " + esc(p.by) : ""}${p.approved ? " · อนุมัติ " + esc(p.approved) : ""}</small>`;
  }
  function runCell(m) {
    if (m.code === BAD_ROW && !m.lamp && m.run !== null) { const c = a2Cnt("shift"); return `<span class="mo-st ${m.run ? "ok" : "off"}">${m.run ? "เดิน" : "หยุด"}</span><small>${m.last ? `ไลน์ออกชิ้นล่าสุด ${dmHm(m.last)} · ` : ""}กะนี้ ${c.ok} ชิ้น${c.ng ? ` · NG ${c.ng}` : ""}</small>`; }
    if (m.lamp) return `<span class="mo-st ${m.run ? "ok" : "no"}">${m.run ? "เดิน" : "หยุด"}</span><small>ไฟทาวเวอร์</small>`;
    if (m.run === null) return `<span class="mo-st mid">ไม่มีข้อมูลสด</span><small>${m.last ? `log ล่าสุด ${dmHm(m.last)}` : "ยังไม่มี log"}</small>`;
    const when = m.last ? hm(m.last) : "";
    return `<span class="mo-st ${m.run ? "ok" : "off"}">${m.run ? "เดิน" : "หยุด"}</span><small>${when ? `${m.ownLog ? "ชิ้นล่าสุด" : "ไลน์ออกชิ้นล่าสุด"} ${dmHm(m.last)}` : "ไม่มีข้อมูลวันนี้"}${m.count ? ` · กะนี้ ${m.count.shift.ok} ชิ้น${m.count.shift.ng ? ` · NG ${m.count.shift.ng}` : ""}` : ""}</small>`;
  }
  function renderCard(b) {
    const st = blockState(b);
    const cur = b.setup && CFG && CFG.current ? CFG.current[b.setup] : null, mdl = modelOf(b);
    const sheets = b.setup ? SETUP.filter((r) => r.machine === b.setup && r.status !== "cancelled") : [];
    const top = sheets[0], pe = (top && top.people) || {}, tm = (top && top.times) || {};
    const statusLine = st.real.length ? "LINE STOP" : st.plan ? "หยุดตามแผน" : st.run ? "เครื่องเดินอยู่" : st.unknown ? "ไม่มีข้อมูลสด" : "เครื่องหยุดอยู่";
    const line = OEE && OEE.lines ? OEE.lines.find((l) => l.code === b.line) : null;
    const s = line && line.sum;
    const blockStops = (D.stops || []).filter((x) => stopInBlock(x, b));
    const showRows = st.ms.length > 1;
    const cm = b.id === "AUTO2" ? mcOf(COUNT_OF_A2) : st.ms[0];
    const setupHtml = !b.setup
      ? `<div class="mo-txt">เครื่องนี้ไม่มีใบ Setup ของตัวเอง</div>`
      : !top ? `<div class="mo-txt">ยังไม่มีใบ Setup</div>`
      : `<div class="mo-txt"><b>${esc(ST_TH[top.status] || top.status)}</b> · #${top.id}<br>
          ${esc((top.prod || {}).fromModel || "-")} ---&gt; ${esc((top.prod || {}).toModel || "-")}<br>
          ${pe.reqBy ? `ขอโดย ${esc(pe.reqBy)} ${hm(tm.reqAt)}` : ""}${pe.acceptBy ? ` · ENGINEER ${esc(pe.acceptBy)}` : ""}${tm.finishAt ? ` · Setup เสร็จ ${hm(tm.finishAt)}` : ""}${pe.afterBy ? ` · เช็คหลังใช้ ${esc(pe.afterBy)}` : ""}</div>`;
    return `<div class="mo-dhead"><div><h2 id="moDlgTitle">${lineDot(b.line)}${esc(b.label)}</h2><small>${esc(LINE_TH[b.line] || "")} · ${statusLine}</small></div>
        <button type="button" class="mo-x" id="moDlgX" aria-label="ปิด">✕</button></div>
      <div class="mo-dbody">
        ${b.id === "ICT" && MODEL_ALARM ? `<div class="mo-row hot" style="cursor:default"><span class="mo-kind ls">MODEL ไม่ตรง</span><b>เครื่องรัน ${esc(MODEL_ALARM.running)}</b><small>ใบ Setup #${esc(MODEL_ALARM.id)} ขอ ${esc(MODEL_ALARM.expect)} · ชิ้นล่าสุด ${hm(MODEL_ALARM.last)}</small></div>` : ""}
        ${blockStops.filter((x) => x.active).map((x) => `<div class="mo-row hot" style="cursor:default"><span class="mo-kind ls">${x.loss === "PLANSTOP" ? "แผน" : "LINE STOP"}</span><b>${esc(LOSS[x.loss] || x.loss)}</b> ตั้งแต่ ${hm(x.start)}<small>${esc(x.issue)}${x.by ? " · " + esc(x.by) : ""}</small></div>`).join("")}
        <div class="mo-sec k-model l-${b.line}"><h3>Model ที่รันอยู่ <a href="/setup?zone=AUTOMATION">เปิดหน้า Setup</a></h3>
          <div class="mo-big">${esc(modelTxt(mdl) || "—")}</div>
          ${!b.setup && b.modelOf ? `<div class="mo-txt">เครื่องนี้ไม่มีใบ Setup ของตัวเอง ขึ้นรุ่นตามเครื่อง ${esc(b.modelOf)}</div>` : ""}
          ${cur && cur.pcbName ? `<div class="mo-txt">PCB ${esc(cur.pcbName)}${cur.customer ? " · " + esc(cur.customer) : ""}</div>` : ""}</div>
        <div class="mo-sec k-setup"><h3>Setup</h3>${setupHtml}</div>
        ${cm && cm.count ? `<div class="mo-sec k-count"><h3>นับชิ้นสด${b.id === "AUTO2" ? ` <small>BAD PART รายชิ้น</small>` : ""}</h3>${(() => { const A2 = b.id === "AUTO2", sh = A2 ? a2Cnt("shift") : cm.count.shift, dy = A2 ? a2Cnt("day") : cm.count.day, ngL = "NG"; return `<div class="mo-oeeb"><span class="pct mo-okv">${sh.ok}</span><span class="mo-txt">ชิ้นดีกะนี้ · ${ngL} <b class="${sh.ng ? "mo-ngv" : ""}">${sh.ng}</b> ชิ้น${A2 && sh.nodata ? ` (NO DATA ${sh.nodata})` : ""} · วันนี้รวม <b>${dy.ok}</b> ชิ้น · ${ngL} <b class="${dy.ng ? "mo-ngv" : ""}">${dy.ng}</b> ชิ้น${A2 && dy.nodata ? ` (NO DATA ${dy.nodata})` : ""}</span></div>`; })()}<div class="mo-txt">ล่าสุด ${dmHm(cm.last)}</div></div>` : ""}
        <div class="mo-sec k-daily"><h3>Daily · PM <a href="/automation?zone=AUTOMATION">เปิดหน้า Daily</a></h3>
          <table class="mo-tbl"><thead><tr>${showRows ? "<th>สถานี</th>" : ""}<th>เครื่อง</th><th>Daily วันนี้</th><th>PM เดือนนี้</th></tr></thead><tbody>
            ${st.ms.map((m) => `<tr>${showRows ? `<td>${esc(m.name)}</td>` : ""}<td>${runCell(m)}</td><td>${dailyCell(m)}</td><td>${pmCell(m)}</td></tr>`).join("")}
          </tbody></table></div>
        <div class="mo-sec k-oee"><h3>OEE วันนี้ · ไลน์ ${esc(LINE_TH[b.line] || "")} <a href="/oee-board">เปิดหน้า OEE</a></h3>
          ${s ? `<div class="mo-oeeb"><span class="pct ${oeeBand(s.oee)}">${s.oee != null ? s.oee + "%" : "—"}</span><span class="mo-txt">ดี <b>${s.good}</b> · NG <b>${s.ng}</b>${s.teep != null ? ` · TEEP <b>${s.teep}%</b>` : ""}</span></div><div class="mo-txt">OEE คิดเป็นรายไลน์ตามสูตรชีต ไม่ใช่รายเครื่อง</div>` : `<div class="mo-txt">กำลังอ่านข้อมูล OEE หรือยังไม่มีของวันนี้</div>`}</div>
        <div class="mo-sec k-ls"><h3>Line Stop วันนี้ <a href="/linestop?zone=AUTOMATION">เปิดหน้า Line Stop</a></h3>
          ${blockStops.length ? `<table class="mo-tbl"><tbody>${blockStops.slice(0, 8).map((x) => `<tr><td>${hm(x.start)}${x.end ? "–" + hm(x.end) : ""}</td><td>${esc(LOSS[x.loss] || x.loss)}<small>${esc(x.issue)}${x.by ? " · " + esc(x.by) : ""}</small></td></tr>`).join("")}</tbody></table>` : `<div class="mo-txt">ไม่มีการแจ้งหยุด</div>`}</div>
      </div>`;
  }
  const dlg = $("moDlg");
  function fillCard(b) {
    dlg.innerHTML = renderCard(b);
    $("moDlgX").onclick = () => dlg.close();
  }
  function openCard(b) {
    if (!D) return;
    openBlock.id = b.id;
    fillCard(b);
    if (!dlg.open) dlg.showModal();
  }
  // กระดาษบนโต๊ะ ADMIN ตอนผู้ดูแลระบบไม่อยู่ — ข้อความและรูปตามที่หน้างานสั่ง (6 พ.ย. 2026)
  function openNote() {
    openBlock.id = "";
    dlg.innerHTML = `<div class="mo-dhead"><div><h2 id="moDlgTitle">📌 ผู้ดูแลระบบไม่อยู่</h2><small>${brkOn === "meet" ? "ไปประชุม 13:00–13:30" : esc(AWAY.label)}</small></div>
        <button type="button" class="mo-x" id="moDlgX" aria-label="ปิด">✕</button></div>
      <div class="mo-dbody mo-notebody">
        <p class="mo-notetxt">ถ้า server ล่มให้ใจเย็นๆ เพราะมันกลับมาเองได้<br>ถ้าไม่ได้ให้สวดมนต์ 🙏</p>
        <img class="mo-noteimg" src="/monitor_img/away_note.jpg" alt="">
      </div>`;
    $("moDlgX").onclick = () => dlg.close();
    if (!dlg.open) dlg.showModal();
  }
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => { openBlock.id = ""; });

  /* ---------- เริ่ม ---------- */
  /* สลับธีม: โหลดภาพครบก่อนค่อยเปลี่ยนทีเดียว จอจะไม่กระพริบเป็นช่องว่าง · โหลดไม่ครบ = คงธีมเดิม รอบถัดไปลองใหม่
   * ⚠ ภาพนิ่งชุดเดิมทุกอย่าง ขนาดเท่ากันทุกธีม ไม่เพิ่มแอนิเมชัน · ทำงานเฉพาะตอนข้ามช่วงเวลา */
  let themeBusy = false, themeRetry = 0;
  async function setTheme(th) {
    if (themeBusy || Date.now() < themeRetry) return;
    themeBusy = true;
    const dir = dirOf(th);
    const names = [...new Set([...document.querySelectorAll("[data-art]")].map((el) => el.dataset.art).concat(["m1", "m2", "m3", "m4", "m5", "m6", "f1"].map((c) => "c_" + c)))];
    const got = await Promise.allSettled(names.map((n) => { const im = new Image(); im.src = ART(n, dir); return im.decode(); }));
    themeBusy = false;
    if (got.some((r) => r.status === "rejected")) { themeRetry = Date.now() + 60e3; return; }
    themeKey = th; artDir = dir;
    document.documentElement.dataset.theme = th;
    document.querySelectorAll("[data-art]").forEach((el) => { el.style.backgroundImage = `url(${ART(el.dataset.art)})`; });
  }
  function tick() {
    const d = new Date(Date.now() + skew), h = d.getHours();
    $("moClock").textContent = `${pad2(h)}:${pad2(d.getMinutes())}`;
    const key = h >= 7 && h < 19 ? "A" : "C";
    const ck = key + (awayNow() ? "-away" : "");
    if (crewKey !== ck) setCrew(ck, !!crewKey);
    breakSync();
    $("moShift").textContent = `${SHIFT_TXT[key]} · ENGINEER ${crewN} คน`;
    const th = themeOf(h);
    if (themeKey !== th) setTheme(th);
    prodStep();
  }
  buildStage();
  fit();
  // รอเฟรมถัดไป — fit() เปลี่ยนความสูงกล่องตัวเองบนมือถือ เรียกตรง ๆ ใน observer เบราว์เซอร์จะฟ้อง ResizeObserver loop
  new ResizeObserver(() => requestAnimationFrame(fit)).observe($("moView"));
  spawnProd();
  tick();
  setInterval(tick, 1000);
  requestAnimationFrame(frame);
  load();
  setInterval(load, 60e3);
  liveSync({
    page: "monitor", busy: () => false,
    onUpdate: () => { load(); },
    on: { monitor: () => load(), iot: () => load() },
  });
})();
