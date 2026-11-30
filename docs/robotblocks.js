/* ===== ต่อบล็อกสั่งรถ แบบ micro:bit (25 พ.ย. 2026) =====
 * หน้างาน: "ทำแบบเอา BLOCK มาต่อได้ไหมคล้ายๆ MICROBIT"
 * Blockly (public/blockly/ — Apache-2.0 · โหลดตอนกดเปิดครั้งแรก ไม่ถ่วงหน้า) → แปลงบล็อกเป็นลำดับขั้น (AST) → server รันทีละขั้น
 * (robot.js: cleanProg / progStep) · ใช้ตัวแปร/ฟังก์ชันของ robot.js ($ D api post load esc) — โหลดหลัง robot.js
 * บล็อกใหม่ = ต้องเพิ่ม 3 ที่: นิยามบล็อก (defineBlocks) · แปลงเป็นขั้น (toStep / toCond) · cleanProg + progStep ใน robot.js */
(function () {
  const L = (s) => (window.I18N && I18N.lang === "en" && I18N.tr ? I18N.tr(s) : s);
  let WS = null, loading = null, CUR = "", PROGS = [], lastHi = "";

  const loadScript = (src) => new Promise((ok, bad) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => bad(new Error("โหลดไฟล์บล็อกไม่ได้ — รีเฟรชหน้าแล้วลองใหม่")); document.head.appendChild(s); });
  function ensureBlockly() {
    if (window.Blockly) return Promise.resolve();
    if (!loading) loading = loadScript("/blockly/blockly_compressed.js").then(() => loadScript(`/blockly/msg/${window.I18N && I18N.lang === "en" ? "en" : "th"}.js`)).then(defineBlocks);
    return loading;
  }

  /* ---------- นิยามบล็อก ---------- */
  const C_MOVE = 200, C_WAIT = 290, C_CTRL = 120, C_SENSE = 20, C_START = 45;
  // จุดในแผนที่ที่มีชื่อ (จุดรับ-ส่ง/จุดเริ่มต้นก่อน) — แผนที่เปลี่ยน dropdown ก็เปลี่ยนตาม
  function nodeOpts() {
    const ns = (D && D.map.nodes || []).filter((n) => n.name).sort((a, b) => (!!b.home - !!a.home) || (!!b.station - !!a.station) || a.name.localeCompare(b.name));
    return ns.length ? ns.map((n) => [(n.home ? "⌂ " : "") + n.name, n.id]) : [[L("(ยังไม่มีจุดในแผนที่)"), ""]];
  }
  const pctOpts = () => (D ? D.cal.pcts : [20, 30, 40, 50, 60, 80, 100]).map((p) => [p + "%", String(p)]);
  function defineBlocks() {
    const B = Blockly.Blocks, F = Blockly.FieldDropdown, NUM = Blockly.FieldNumber;
    const def = (type, colour, build, opt = {}) => {
      B[type] = { init() {
        build.call(this);
        this.setColour(colour);
        if (opt.out) this.setOutput(true, "Boolean");
        else if (opt.hat) { this.setNextStatement(true); }
        else { this.setPreviousStatement(true); if (!opt.end) this.setNextStatement(true); }
        if (opt.tip) this.setTooltip(L(opt.tip));
      } };
    };
    def("rb_start", C_START, function () { this.appendDummyInput().appendField("▶ " + L("เมื่อกดเริ่ม")); }, { hat: 1, tip: "โปรแกรมเริ่มทำจากบล็อกที่ต่อใต้บล็อกนี้" });
    def("rb_goto", C_MOVE, function () { this.appendDummyInput().appendField(L("ไปจุด")).appendField(new F(nodeOpts), "NODE"); }, { tip: "วิ่งตามเทปไปจุดนั้น แล้วไปบล็อกถัดไปเมื่อถึง" });
    def("rb_home", C_MOVE, function () { this.appendDummyInput().appendField("⌂ " + L("กลับจุดเริ่มต้น")); });
    def("rb_move", C_MOVE, function () {
      this.appendDummyInput().appendField(new F([[L("เดินหน้า"), "F"], [L("ถอย"), "B"]]), "DIR").appendField(new NUM(50, 1, 100000), "CM").appendField(L("ซม.") + " · " + L("แรง")).appendField(new F(pctOpts), "PCT");
    }, { tip: "ขยับตามระยะ (คิดจากเวลา) — หลังขยับ รถไม่รู้ว่าอยู่จุดไหน ใช้บล็อก \"ตั้งว่ารถอยู่ที่จุด\" ก่อนสั่งไปจุด" });
    def("rb_turn", C_MOVE, function () {
      this.appendDummyInput().appendField(L("หมุน")).appendField(new F([[L("ซ้าย"), "L"], [L("ขวา"), "R"]]), "DIR").appendField(new NUM(90, 1, 3600), "DEG").appendField(L("องศา") + " · " + L("แรง")).appendField(new F(pctOpts), "PCT");
    });
    def("rb_here", C_MOVE, function () { this.appendDummyInput().appendField("📍 " + L("ตั้งว่ารถอยู่ที่จุด")).appendField(new F(nodeOpts), "NODE"); }, { tip: "เหมือนกด \"รถอยู่ตรงนี้\" — ใช้หลังขยับตามระยะ" });
    def("rb_wait", C_WAIT, function () { this.appendDummyInput().appendField(L("รอ")).appendField(new NUM(3, 0.1, 3600, 0.1), "S").appendField(L("วินาที")); });
    def("rb_btn", C_WAIT, function () { this.appendDummyInput().appendField("🔘 " + L("รอจนกดปุ่มบนรถ")); }, { tip: "ปุ่มบนรถ / ปุ่มปล่อยรถบนจอ / ▶ ปล่อยรถในเว็บ" });
    def("rb_until", C_WAIT, function () { this.appendValueInput("COND").setCheck("Boolean").appendField(L("รอจนกว่า")); });
    def("rb_repeat", C_CTRL, function () {
      this.appendDummyInput().appendField(L("ทำซ้ำ")).appendField(new NUM(3, 0, 1000, 1), "N").appendField(L("ครั้ง"));
      this.appendStatementInput("DO");
    });
    def("rb_forever", C_CTRL, function () { this.appendDummyInput().appendField(L("ทำซ้ำตลอด")); this.appendStatementInput("DO"); }, { end: 1, tip: "วนไม่จบ — กด ■ หยุดโปรแกรม เพื่อเลิก" });
    def("rb_if", C_CTRL, function () {
      this.appendValueInput("COND").setCheck("Boolean").appendField(L("ถ้า"));
      this.appendStatementInput("DO").appendField(L("ทำ"));
      this.appendStatementInput("ELSE").appendField(L("ไม่งั้น"));
    });
    def("rb_stop", C_CTRL, function () { this.appendDummyInput().appendField("■ " + L("หยุดโปรแกรม")); }, { end: 1 });
    def("rb_c_batt", C_SENSE, function () { this.appendDummyInput().appendField("🔋 " + L("แบตต่ำกว่า")).appendField(new NUM(20, 0, 100, 1), "V").appendField("%"); }, { out: 1, tip: "ต้องต่อสายวัดแบต P33 ก่อน" });
    def("rb_c_near", C_SENSE, function () { this.appendDummyInput().appendField("🛡️ " + L("มีของข้างหน้าใกล้กว่า")).appendField(new NUM(50, 2, 400, 1), "V").appendField(L("ซม.")); }, { out: 1 });
    def("rb_c_person", C_SENSE, function () { this.appendDummyInput().appendField("🙋 " + L("มีคนใกล้รถ")); }, { out: 1, tip: "PIR โดมขาว — ใช้ได้ตอนรถจอด" });
    def("rb_c_at", C_SENSE, function () { this.appendDummyInput().appendField("📍 " + L("รถอยู่ที่จุด")).appendField(new F(nodeOpts), "NODE"); }, { out: 1 });
    def("rb_c_calls", C_SENSE, function () { this.appendDummyInput().appendField("📣 " + L("มีคนเรียกรถ")); }, { out: 1 });
    def("rb_c_not", C_SENSE, function () { this.appendValueInput("A").setCheck("Boolean").appendField(L("ไม่")); }, { out: 1 });
    def("rb_c_and", C_SENSE, function () { this.appendValueInput("A").setCheck("Boolean"); this.appendValueInput("B").setCheck("Boolean").appendField(L("และ")); this.setInputsInline(true); }, { out: 1 });
    def("rb_c_or", C_SENSE, function () { this.appendValueInput("A").setCheck("Boolean"); this.appendValueInput("B").setCheck("Boolean").appendField(L("หรือ")); this.setInputsInline(true); }, { out: 1 });
  }
  const TOOLBOX = () => ({ kind: "categoryToolbox", contents: [
    { kind: "category", name: L("เริ่มโปรแกรม"), colour: String(C_START), contents: [{ kind: "block", type: "rb_start" }] },
    { kind: "category", name: L("เคลื่อนที่"), colour: String(C_MOVE), contents: ["rb_goto", "rb_home", "rb_move", "rb_turn", "rb_here"].map((type) => ({ kind: "block", type })) },
    { kind: "category", name: L("รอ"), colour: String(C_WAIT), contents: ["rb_wait", "rb_btn", "rb_until"].map((type) => ({ kind: "block", type })) },
    { kind: "category", name: L("วนซ้ำ / เงื่อนไข"), colour: String(C_CTRL), contents: ["rb_repeat", "rb_forever", "rb_if", "rb_stop"].map((type) => ({ kind: "block", type })) },
    { kind: "category", name: L("เซนเซอร์"), colour: String(C_SENSE), contents: ["rb_c_batt", "rb_c_near", "rb_c_person", "rb_c_at", "rb_c_calls", "rb_c_not", "rb_c_and", "rb_c_or"].map((type) => ({ kind: "block", type })) },
  ] });

  /* ---------- บล็อก → ลำดับขั้น (ตรงกับ cleanProg ใน robot.js) ---------- */
  function chain(b) { const out = []; for (; b; b = b.getNextBlock()) { if (b.isEnabled && !b.isEnabled()) continue; const s = toStep(b); if (s) out.push(s); } return out; }
  function toStep(b) {
    const f = (n) => b.getFieldValue(n), sub = (n) => chain(b.getInputTargetBlock(n)), id = b.id;
    switch (b.type) {
      case "rb_goto": return { op: "goto", b: id, node: f("NODE") };
      case "rb_home": return { op: "home", b: id };
      case "rb_here": return { op: "here", b: id, node: f("NODE") };
      case "rb_move": return { op: "move", b: id, dir: f("DIR"), cm: +f("CM"), pct: +f("PCT") };
      case "rb_turn": return { op: "turn", b: id, dir: f("DIR"), deg: +f("DEG"), pct: +f("PCT") };
      case "rb_wait": return { op: "wait", b: id, s: +f("S") };
      case "rb_btn": return { op: "btn", b: id };
      case "rb_until": return { op: "until", b: id, cond: toCond(b.getInputTargetBlock("COND")) };
      case "rb_repeat": return { op: "repeat", b: id, n: +f("N"), body: sub("DO") };
      case "rb_forever": return { op: "forever", b: id, body: sub("DO") };
      case "rb_if": return { op: "if", b: id, cond: toCond(b.getInputTargetBlock("COND")), then: sub("DO"), else: sub("ELSE") };
      case "rb_stop": return { op: "stop", b: id };
    }
    return null;
  }
  function toCond(b) {
    if (!b) return { k: "false" };
    const f = (n) => b.getFieldValue(n), in_ = (n) => toCond(b.getInputTargetBlock(n));
    switch (b.type) {
      case "rb_c_batt": return { k: "batt", v: +f("V") };
      case "rb_c_near": return { k: "near", v: +f("V") };
      case "rb_c_person": return { k: "person" };
      case "rb_c_calls": return { k: "calls" };
      case "rb_c_at": return { k: "at", node: f("NODE") };
      case "rb_c_not": return { k: "not", c: in_("A") };
      case "rb_c_and": return { k: "and", a: in_("A"), b: in_("B") };
      case "rb_c_or": return { k: "or", a: in_("A"), b: in_("B") };
    }
    return { k: "false" };
  }
  function buildAst() {
    const start = WS.getTopBlocks(false).find((b) => b.type === "rb_start");
    if (!start) throw new Error(L("ต้องมีบล็อก \"เมื่อกดเริ่ม\" แล้วต่อบล็อกอื่นไว้ใต้มัน"));
    return chain(start.getNextBlock());
  }

  /* ---------- หน้าต่าง ---------- */
  function msg(t, bad) { const el = $("rbBlkSt"); el.textContent = t; el.classList.toggle("bad", !!bad); }
  // โปรแกรมตัวอย่างตอนกด "ใหม่": เริ่ม → ไปจุดรับ-ส่งแรก → รอกดปุ่ม → กลับจุดเริ่มต้น
  function sample() {
    const st = (D.map.nodes || []).find((n) => n.station && !n.home && n.name);
    const goto = st ? { type: "rb_goto", fields: { NODE: st.id }, next: { block: { type: "rb_btn", next: { block: { type: "rb_home" } } } } } : { type: "rb_wait", fields: { S: 3 } };
    return { blocks: { languageVersion: 0, blocks: [{ type: "rb_start", x: 30, y: 30, next: { block: goto } }] } };
  }
  function fillList() {
    const sel = $("rbBlkList");
    sel.innerHTML = `<option value="">${esc(L("— โปรแกรมที่บันทึกไว้ —"))}</option>` + PROGS.map((p) => `<option value="${esc(p.id)}"${p.id === CUR ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  }
  async function loadProgs() { PROGS = await api("/api/robot/progs"); fillList(); }
  function openProg(p) {
    WS.clear();
    try { Blockly.serialization.workspaces.load(p ? p.ws : sample(), WS); } catch (e) { msg(L("เปิดโปรแกรมไม่ได้") + ": " + e.message, true); }
    CUR = p ? p.id : ""; $("rbBlkName").value = p ? p.name : ""; fillList(); lastHi = "";
  }
  async function open() {
    $("rbBlk").hidden = false;
    msg(L("กำลังโหลดบล็อก…"));
    try { await ensureBlockly(); } catch (e) { msg(e.message, true); return; }
    if (!WS) {
      const dark = document.body.classList.contains("dark");
      const theme = dark ? Blockly.Theme.defineTheme("rbdark", { base: Blockly.Themes.Classic, componentStyles: {
        workspaceBackgroundColour: "#0f1722", toolboxBackgroundColour: "#1a2332", toolboxForegroundColour: "#e5e7eb",
        flyoutBackgroundColour: "#1c2734", flyoutForegroundColour: "#e5e7eb", flyoutOpacity: 0.95, scrollbarColour: "#4b5b70", insertionMarkerColour: "#fff" } }) : Blockly.Themes.Classic;
      WS = Blockly.inject("rbBlkWs", { toolbox: TOOLBOX(), theme, trashcan: true, media: "/blockly/media/", sounds: false,   // รูปจากเว็บเราเอง (ค่าเริ่มของ Blockly ไปเอาจากเน็ตนอก) maxInstances: { rb_start: 1 },
        zoom: { controls: true, wheel: true, startScale: window.innerWidth < 700 ? 0.8 : 1 }, grid: { spacing: 24, length: 2, colour: dark ? "#223042" : "#e2e8f0", snap: true }, move: { scrollbars: true, drag: true, wheel: false } });
      try { await loadProgs(); } catch (e) { msg(e.message, true); }
      openProg(PROGS.find((p) => p.id === lsGet("rb_blk_cur")) || null);
    } else { Blockly.svgResize(WS); try { await loadProgs(); } catch {} }
    sync();
  }
  function close() { $("rbBlk").hidden = true; if (CUR) lsSet("rb_blk_cur", CUR); }

  // ทุกครั้งที่หน้าโหลดข้อมูลรถใหม่ (robot.js load()) — ไฮไลต์บล็อกที่รถกำลังทำ + สถานะ
  function sync() {
    if (!D) return;
    const r = D.robot, p = r.prog, can = D.me && D.me.canCall;
    $("rbBlkBtn").hidden = !can;
    if ($("rbBlk").hidden || !WS) return;
    const hi = p ? p.cur : "";
    if (hi !== lastHi) { lastHi = hi; try { WS.highlightBlock(hi && WS.getBlockById(hi) ? hi : null); } catch {} }
    $("rbBlkRun").disabled = !!p || !r.online; $("rbBlkStop").disabled = !p;
    if (!$("rbBlkSt").classList.contains("bad") || p) {
      if (p) msg(`▶ ${L("กำลังรัน")} "${p.name}" · ${p.step || "…"}`);
      else if (r.progLast && Date.now() - r.progLast.at < 120000) msg(`"${r.progLast.name}" — ${r.progLast.msg}`, /หยุดที่|แบตต่ำ/.test(r.progLast.msg));
      else msg(r.online ? L("ต่อบล็อกใต้ \"เมื่อกดเริ่ม\" แล้วกด ▶ รันโปรแกรม · บล็อกที่รถกำลังทำจะขึ้นสีเหลือง") : L("รถขาดการติดต่อ — รันไม่ได้"));
    }
  }
  window.rbBlkSync = sync;

  function init() {
    $("rbBlkBtn").onclick = open;
    $("rbBlkClose").onclick = close;
    $("rbBlkNew").onclick = () => openProg(null);
    $("rbBlkList").onchange = () => openProg(PROGS.find((p) => p.id === $("rbBlkList").value) || null);
    $("rbBlkSave").onclick = async () => {
      const name = $("rbBlkName").value.trim();
      if (!name) { msg(L("ตั้งชื่อโปรแกรมก่อน"), true); $("rbBlkName").focus(); return; }
      try {
        const j = await post("/api/robot/progs", { id: CUR, name, ws: Blockly.serialization.workspaces.save(WS), ast: buildAst() });
        CUR = j.id; lsSet("rb_blk_cur", CUR); await loadProgs(); msg(L("บันทึกแล้ว") + ` — "${name}"`);
      } catch (e) { msg(e.message, true); }
    };
    let delArm = 0;
    $("rbBlkDel").onclick = async () => {
      if (!CUR) return msg(L("ยังไม่ได้เลือกโปรแกรมที่บันทึกไว้"), true);
      if (Date.now() - delArm > 3000) { delArm = Date.now(); return msg(L("กดลบอีกครั้งเพื่อยืนยัน"), true); }
      try { await api("/api/robot/progs/" + CUR, { method: "DELETE" }); CUR = ""; await loadProgs(); openProg(null); msg(L("ลบแล้ว")); } catch (e) { msg(e.message, true); }
    };
    $("rbBlkRun").onclick = async () => {
      try { $("rbBlkSt").classList.remove("bad"); await post("/api/robot/prog/run", { ast: buildAst(), name: $("rbBlkName").value.trim() || L("ไม่มีชื่อ") }); await load(); }
      catch (e) { msg(e.message, true); }
    };
    $("rbBlkStop").onclick = async () => { try { await post("/api/robot/prog/stop", {}); await load(); } catch (e) { msg(e.message, true); } };
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("rbBlk").hidden && !document.querySelector(".blocklyWidgetDiv[style*='display: block']")) close(); });
    window.addEventListener("resize", () => { if (WS && !$("rbBlk").hidden) Blockly.svgResize(WS); });
  }
  init();
})();
