/* ===== i18n — เลือกภาษา ไทย / อังกฤษ =====
 * ใช้ร่วมกันได้ทุกหน้า โหลดก่อนสคริปต์ของหน้านั้น:  <script src="i18n.js"></script>
 *
 * ภาษาที่ใช้ ตัดสินตามลำดับนี้:
 *   1. ?lang= ใน URL   (ลิงก์จากหน้าแรกพ่วงมาให้ ผู้ใช้เลือกครั้งเดียวใช้ได้ทุกหน้า)
 *   2. localStorage.dcm_lang   (จำไว้ข้ามการเปิดเว็บ)
 *   3. "th"  (ค่าเริ่มต้น — ของเดิมทั้งหมดเป็นภาษาไทย)
 *
 * วิธีแปะข้อความในหน้า HTML:
 *   <h2 data-i18n="home.pickZone"></h2>           -> ใส่เป็น textContent
 *   <p  data-i18n-html="home.desc"></p>           -> ใส่เป็น innerHTML (มี <br> ได้)
 *   <input data-i18n-attr="placeholder:form.name">-> ใส่ลง attribute
 * แล้วเรียก I18N.apply() หลังวาด DOM เสร็จ (I18N.setLang() เรียกให้เองอยู่แล้ว)
 *
 * เพิ่มคำแปลใหม่: เติม key ลง DICT.th และ DICT.en ให้ครบทั้งคู่
 * ถ้าไม่มีคำแปลในภาษาที่เลือก จะถอยไปใช้ภาษาไทย แล้วค่อยเป็นตัว key เอง
 */
window.I18N = (function () {
  var LANGS = ["th", "en"];
  var DEFAULT_LANG = "th";

  /* ธงข้างปุ่มเลือกภาษา — วาดเองด้วย SVG ไม่ใช้อีโมจิธงชาติ (🇹🇭)
   * เพราะ Windows ไม่มีฟอนต์ธงชาติ — จะขึ้นเป็นกล่องตัวอักษร "TH"/"GB" แทน
   * เครื่องหน้างานเป็น Windows ทั้งหมด จึงต้องวาดเอง */
  var FLAG_SVG = {
    th: '<svg class="lang-flag" viewBox="0 0 60 40" aria-hidden="true">' +
        '<rect width="60" height="40" fill="#A51931"/>' +
        '<rect y="6.67" width="60" height="26.66" fill="#F4F5F8"/>' +
        '<rect y="13.33" width="60" height="13.34" fill="#2D2A4A"/></svg>',
    en: '<svg class="lang-flag" viewBox="0 0 60 40" aria-hidden="true">' +
        '<rect width="60" height="40" fill="#012169"/>' +
        '<path d="M0,0 L60,40 M60,0 L0,40" stroke="#fff" stroke-width="9"/>' +
        '<path d="M0,0 L60,40 M60,0 L0,40" stroke="#C8102E" stroke-width="4"/>' +
        '<path d="M30,0 V40 M0,20 H60" stroke="#fff" stroke-width="13"/>' +
        '<path d="M30,0 V40 M0,20 H60" stroke="#C8102E" stroke-width="7"/></svg>',
  };
  var LANG_LABEL = { th: "ไทย", en: "EN" };

  var DICT = {
    th: {
      "lang.th": "ไทย",
      "lang.en": "EN",
      "lang.switch": "เปลี่ยนภาษา",

      "home.title": "ระบบโรงงาน — หน้าหลัก",
      "home.sub.pickDept": "เลือกฝ่ายที่ต้องการใช้งาน",
      "home.backDept": "← เลือกฝ่ายอื่น",
      "dept.PRODUCTION.name": "PRODUCTION",
      "dept.PRODUCTION.desc": "ฝ่ายผลิต<br>งานของแต่ละพื้นที่",
      "dept.ENGINEER.name": "ENGINEER",
      "dept.ENGINEER.desc": "ฝ่ายวิศวกรรม<br>ตรวจเช็คเครื่องจักร · อะไหล่ · OEE",
      "home.deptEmpty": "ยังไม่ได้ใส่ระบบของฝ่ายนี้",
      "home.deptEmptyNote": "พื้นที่นี้ของฝ่ายผลิตยังว่างอยู่ รอใส่ข้อมูลภายหลัง",
      "home.sub.pickArea": "เลือกพื้นที่ที่ต้องการใช้งาน",
      "home.needLogin": "เข้าสู่ระบบก่อนเข้าใช้งาน",
      "home.needLoginNote": "ฝ่าย ENGINEER ต้องเข้าสู่ระบบก่อน — จะเห็นเฉพาะพื้นที่ที่บัญชีนี้ดูแล",
      "home.loginBtn": "🔑 เข้าสู่ระบบ",
      "home.noZones": "บัญชีนี้ยังไม่ได้กำหนดพื้นที่ — ให้ผู้ดูแลระบบหรือ Supervisor ติ๊กพื้นที่ให้ที่ ตั้งค่าระบบ → ผู้ใช้",
      "home.sub.pickSystem": "เลือกระบบที่ต้องการใช้งาน",
      "home.back": "← เลือกพื้นที่อื่น",
      "home.enter": "เข้าใช้งาน →",
      "home.soon": "กำลังออกแบบ",
      "home.foot": "ใช้งานผ่านเครือข่าย LAN ภายในโรงงาน",
      "home.machines": "{n} เครื่อง",
      "home.noMachines": "ยังไม่มีเครื่อง",
      "home.systems": "{n} ระบบ",
      "home.settings": "⚙️ ตั้งค่าระบบ (ผู้ดูแลระบบ)",

      "sys.daily.name": "DAILY CHECK",
      "sys.daily.desc": "ตรวจเช็คและบำรุงรักษาเครื่องจักร<br>Daily Check · PM · Dashboard",
      "sys.spare.name": "SPARE PART",
      "sys.spare.desc": "ระบบเบิก-จ่าย และสั่งซื้ออะไหล่<br>Stock · Withdraw · Order",
      "sys.fixture.name": "FIXTURE",
      "sys.fixture.desc": "บำรุงรักษา fixture รายเดือน<br>ค้นด้วยเลข fixture · เช็คตามรอบ",
      "sys.oee.name": "MACHINE OEE",
      "sys.oee.desc": "OEE จาก log เวลาจริงของเครื่อง<br>Availability · Cycle · Downtime",
      "sys.trace.name": "TRACEABILITY",
      "sys.trace.desc": "วิเคราะห์ข้อมูลการทดสอบชิ้นงาน<br>ICT · FCT · EOL · COMMU · Yield",
      "sys.shift.name": "SHIFT MEETING",
      "sys.shift.desc": "บันทึกปัญหาและส่งต่องานระหว่างกะ<br>Issue Log · Handover · Owner",
      "sys.revision.name": "REVISION LOG",
      "sys.revision.desc": "บันทึกการแก้ไขโปรแกรมรายวัน<br>Before / After · Backup · Verify",
      "sys.setup.name": "SETUP REQUISITION",
      "sys.setup.desc": "ขอ Setup เปลี่ยนรุ่น แจ้งช่างทันที<br>Production ขอ · ช่าง Setup · ENG อนุมัติ",
      "sys.linestop.name": "LINE STOP",
      "sys.linestop.desc": "บันทึกสาเหตุไลน์หยุด เวลามาจากเครื่อง<br>ขึ้นเฉพาะเครื่องแรกที่หยุด · Export ชีต OEE Loss",
      "sys.monitor.name": "MONITOR",
      "sys.monitor.desc": "ผังไลน์สด เห็นว่าใครทำอะไรอยู่<br>เครื่องเดิน/หยุด · Setup · Daily · PM · Line Stop",
      "sys.monitor.descZ": "งานของพื้นที่นี้ตอนนี้ · ใครทำอะไรอยู่<br>Line Stop · Setup · Fixture ที่ใช้อยู่",   // MONITOR ของพื้นที่อื่น (28 พ.ย. 2026)
      "hub.name": "รวมทุกพื้นที่",
      "hub.desc": "Line Stop + Setup ทุกพื้นที่ในหน้าเดียว<br>ติดดาวพื้นที่ที่ดูแล · แจ้งเตือน · ใครกำลังทำอะไร",
      "sys.oeemon.name": "OEE MONITOR",
      "sys.oeemon.desc": "วัดประสิทธิภาพเครื่องจักร<br>OEE · Downtime · คำนวณอัตโนมัติ",

      "spare.zoneBadge": "อะไหล่ของ {zone}",
    },
    en: {
      "lang.th": "TH",
      "lang.en": "English",
      "lang.switch": "Change language",

      "home.title": "Factory Management System",
      "home.sub.pickDept": "Choose a department",
      "home.backDept": "← Choose another department",
      "dept.PRODUCTION.name": "PRODUCTION",
      "dept.PRODUCTION.desc": "Production department<br>Work of each area",
      "dept.ENGINEER.name": "ENGINEER",
      "dept.ENGINEER.desc": "Engineering department<br>Machine checks · Spare parts · OEE",
      "home.deptEmpty": "No systems here yet",
      "home.deptEmptyNote": "This production area is still empty - content comes later",
      "home.sub.pickArea": "Choose an area to work in",
      "home.needLogin": "Log in to continue",
      "home.needLoginNote": "ENGINEER requires a login — you will see only the areas your account looks after",
      "home.loginBtn": "🔑 Log in",
      "home.noZones": "This account has no area yet — ask an admin or Supervisor to tick areas in Settings → Users",
      "home.sub.pickSystem": "Choose a system to open",
      "home.back": "← Choose another area",
      "home.enter": "Open →",
      "home.soon": "Coming soon",
      "home.foot": "Runs on the factory LAN",
      "home.machines": "{n} machines",
      "home.noMachines": "No machines yet",
      "home.systems": "{n} systems",
      "home.settings": "⚙️ System settings (admin)",

      "sys.daily.name": "DAILY CHECK",
      "sys.daily.desc": "Machine inspection and maintenance<br>Daily Check · PM · Dashboard",
      "sys.spare.name": "SPARE PART",
      "sys.spare.desc": "Spare part stock, withdraw and ordering<br>Stock · Withdraw · Order",
      "sys.fixture.name": "FIXTURE",
      "sys.fixture.desc": "Monthly fixture maintenance<br>Search by fixture no · check by round",
      "sys.oee.name": "MACHINE OEE",
      "sys.oee.desc": "OEE from the machine's real-time log<br>Availability · Cycle · Downtime",
      "sys.trace.name": "TRACEABILITY",
      "sys.trace.desc": "Production test result analysis<br>ICT · FCT · EOL · COMMU · Yield",
      "sys.shift.name": "SHIFT MEETING",
      "sys.shift.desc": "Issue log and shift-to-shift handover<br>Issue Log · Handover · Owner",
      "sys.revision.name": "REVISION LOG",
      "sys.revision.desc": "Daily record of program changes<br>Before / After · Backup · Verify",
      "sys.setup.name": "SETUP REQUISITION",
      "sys.setup.desc": "Request a model change, technicians notified at once<br>Production requests · Technician sets up · ENG approves",
      "sys.linestop.name": "LINE STOP",
      "sys.linestop.desc": "Record why the line stopped, times come from the machines<br>First stopped machine only · Export to the OEE Loss sheet",
      "sys.monitor.name": "MONITOR",
      "sys.monitor.desc": "Live line map showing who is doing what<br>Running/stopped · Setup · Daily · PM · Line Stop",
      "sys.monitor.descZ": "This area right now · who is doing what<br>Line Stop · Setup · Fixtures in use",
      "hub.name": "ALL AREAS",
      "hub.desc": "Line Stop + Setup of every area on one page<br>Star your areas · Alerts · Who is doing what",
      "sys.oeemon.name": "OEE MONITOR",
      "sys.oeemon.desc": "Machine efficiency monitoring<br>OEE · Downtime · auto calculated",

      "spare.zoneBadge": "{zone} stock",
    },
  };

  function pickLang() {
    var q = "";
    try { q = new URLSearchParams(location.search).get("lang") || ""; } catch (e) {}
    if (LANGS.indexOf(q) >= 0) { store(q); return q; }
    var saved = "";
    try { saved = localStorage.getItem("dcm_lang") || ""; } catch (e) {}
    return LANGS.indexOf(saved) >= 0 ? saved : DEFAULT_LANG;
  }
  function store(l) { try { localStorage.setItem("dcm_lang", l); } catch (e) {} }

  var lang = pickLang();
  var listeners = [];

  // t("home.machines", {n: 19}) -> "19 เครื่อง"
  function t(key, vars) {
    var s = DICT[lang] && DICT[lang][key];
    if (s === undefined) s = DICT[DEFAULT_LANG][key];
    if (s === undefined) return key;
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        s = s.split("{" + k + "}").join(vars[k]);
      });
    }
    return s;
  }

  // แปลทุก element ที่แปะ data-i18n* ไว้ (เรียกซ้ำได้ ไม่พัง)
  function apply(root) {
    root = root || document;
    root.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    root.querySelectorAll("[data-i18n-html]").forEach(function (el) {
      el.innerHTML = t(el.getAttribute("data-i18n-html"));
    });
    root.querySelectorAll("[data-i18n-attr]").forEach(function (el) {
      // รูปแบบ "placeholder:key" คั่นหลายตัวด้วย ,
      el.getAttribute("data-i18n-attr").split(",").forEach(function (pair) {
        var i = pair.indexOf(":");
        if (i > 0) el.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
      });
    });
    // ชื่อแท็บอยู่นอก <body> จึงรับคีย์ผ่าน <html data-i18n-title="..."> แทน
    var tk = document.documentElement.getAttribute("data-i18n-title");
    if (tk) document.title = t(tk);
    document.documentElement.setAttribute("lang", lang);
  }

  function setLang(l) {
    if (LANGS.indexOf(l) < 0 || l === lang) return;
    lang = l; store(l);
    apply();
    listeners.forEach(function (fn) { try { fn(lang); } catch (e) {} });
    // จำไว้ใน URL ด้วย เผื่อผู้ใช้ copy ลิงก์ไปเปิดที่อื่น (ไม่ reload หน้า)
    try {
      var u = new URL(location.href);
      u.searchParams.set("lang", lang);
      if (autoOn) { location.replace(u.toString()); return; }
      history.replaceState(null, "", u);
    } catch (e) {}
  }

  // ให้หน้าที่วาดเนื้อหาด้วย JS มาลงทะเบียนวาดใหม่ตอนเปลี่ยนภาษา
  function onChange(fn) { listeners.push(fn); }

  // เติม ?lang= ให้ลิงก์ที่พาไปหน้าอื่น (ภาษาจะได้ตามไปด้วย)
  function href(url) {
    return url + (url.indexOf("?") >= 0 ? "&" : "?") + "lang=" + lang;
  }

  // ปุ่มสลับภาษา ไทย | EN — ใส่ลงกล่องที่ส่งมา
  function mountSwitch(el) {
    if (!el) return;
    el.className = (el.className ? el.className + " " : "") + "lang-switch";
    el.setAttribute("role", "group");
    el.setAttribute("aria-label", t("lang.switch"));
    function draw() {
      el.innerHTML = LANGS.map(function (l) {
        return '<button type="button" data-lang="' + l + '" class="lang-btn' + (l === lang ? " on" : "") +
               '" aria-pressed="' + (l === lang) + '">' + (FLAG_SVG[l] || "") +
               "<span>" + (LANG_LABEL[l] || l.toUpperCase()) + "</span></button>";
      }).join("");
    }
    draw();
    el.addEventListener("click", function (e) {
      var b = e.target.closest("[data-lang]");
      if (b) setLang(b.getAttribute("data-lang"));
    });
    onChange(draw);
  }


  /* ===================================================================
   * ชั้นแปลอัตโนมัติ (auto layer)
   * -------------------------------------------------------------------
   * หน้าอื่นนอกจากหน้าแรกมีข้อความไทยฝังอยู่ในโค้ดราว 2,200 จุด
   * (app.js อย่างเดียว 600 จุด) การไล่แปะ data-i18n ทีละจุดในระบบที่ใช้งานจริง
   * และไม่มี git ให้ย้อนกลับ เสี่ยงเกินไป — จึงดักแปลที่ชั้น DOM แทน:
   *
   *   1. เดินอ่าน text node + attribute ที่ผู้ใช้เห็น แล้วเทียบกับ I18N_DICT
   *   2. MutationObserver คอยแปลของที่ JS วาดเพิ่มทีหลัง (ตาราง/โมดัล/toast)
   *   3. ครอบ alert/confirm/prompt เพราะไม่ได้ผ่าน DOM
   *
   * แปลเฉพาะข้อความที่ "ตรงเป๊ะ" กับ dictionary เท่านั้น
   * ข้อมูลที่ผู้ใช้พิมพ์เอง ชื่อเครื่อง serial ตัวเลข จึงไม่ถูกแตะ
   *
   * ทำงานเมื่อ lang === "en" เท่านั้น — ภาษาไทยคือของเดิม ไม่มีการประมวลผลใดๆ
   * =================================================================== */

  var THAI = /[฀-๿]/;
  /* ช่วงตัวอักษรไทยติดกัน (มีช่องว่างคั่นได้) = หน่วยที่เอาไปเทียบ dictionary
   * ตัวเลือกแรกดักตัวย่อที่มีจุดคั่น ("ม.ค.", "เม.ย.") ให้เป็นก้อนเดียว —
   * ถ้าไม่ดัก "ก.พ. 2569" จะถูกหั่นเป็น "ก" + "พ" แล้ว "พ" ไปตรงกับ "พ" (พุธ)
   * กลายเป็น "ก.Wed 2569" ส่วนจุดท้ายประโยคธรรมดาไม่โดนดูด เพราะตัวเลือกแรก
   * บังคับว่าต้องมีจุดคั่นกลางอย่างน้อยหนึ่งจุด */
  var THAI_RUN = /[฀-๿]+(?:\.[฀-๿]+)+\.?|[฀-๿][฀-๿ ]*/g;

  var autoOn = false;          // หน้านี้เปิดชั้นแปลอัตโนมัติไว้ไหม
  var observer = null;
  // attribute ที่ผู้ใช้มองเห็น (title = tooltip, value = ป้ายบนปุ่ม)
  var ATTRS = ["placeholder", "title", "aria-label", "alt", "data-tip"];
  /* แท็กที่ห้ามแตะ — script/style ไม่ใช่ข้อความ, textarea คือข้อมูลที่ผู้ใช้พิมพ์
   * pre ใช้โชว์เนื้อไฟล์ log ดิบในหน้า Traceability จึงไม่ควรแตะ
   * ส่วน code ไม่ได้กันไว้ เพราะในโปรเจกต์นี้ใช้เขียนเส้นทางเมนู
   * (settings.html: "พื้นที่ → DAILY CHECK → อื่นๆ") ซึ่งต้องแปล
   * ที่เหลือเป็นชื่อไฟล์/พาธ ซึ่งไม่มีทางตรงกับ dictionary อยู่แล้ว */
  var SKIP_TAG = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, PRE: 1 };

  function dict() { return window.I18N_DICT || null; }

  /* แปลข้อความหนึ่งชิ้น คืนค่าเดิมถ้าแปลไม่ได้
   * ลำดับ: ทั้งประโยคก่อน -> ถ้าไม่เจอค่อยไล่แปลทีละช่วงอักษรไทย
   * (ประโยคที่มี ${...} ปนจะไม่มีวันตรงทั้งประโยค จึงต้องมีขั้นที่สอง) */
  function tr(s) {
    var d = dict();
    if (!d || !s || !THAI.test(s)) return s;

    // เก็บช่องว่างหัว/ท้ายไว้ เพราะบางที่ใช้จัดระยะ
    var lead = s.match(/^\s*/)[0], trail = s.match(/\s*$/)[0];
    var core = s.slice(lead.length, s.length - trail.length);

    var whole = d[core.replace(/\s+/g, " ")];
    if (whole !== undefined) return lead + whole + trail;

    /* "น." ต่อท้ายเวลา (25 พ.ย. 2026 หน้างาน: "แก้เรื่องภาษาด้วยนะเช็คทุกอัน") — "13:34 น." = นาฬิกา → "13:34"
     * · ตัวเลขเฉย ๆ + "น." (หน้า OEE "หยุด 5 น.") = นาที → "5 min" · ตัวเดียวแปลจาก dictionary ไม่ได้ (คีย์ "น" ชนคำอื่น) */
    var hit = false;
    var tm = core.replace(/(\d{1,2}[:.]\d{2})\s*น\.(?![฀-๿])/g, "$1").replace(/(\d+)\s*น\.(?![฀-๿])/g, "$1 min");
    if (tm !== core) {
      hit = true; core = tm;
      if (!THAI.test(core)) return lead + core + trail;
      whole = d[core.replace(/\s+/g, " ")];
      if (whole !== undefined) return lead + whole + trail;
    }

    var out = core.replace(THAI_RUN, function (m) {
      // ช่องว่างท้าย run เป็นตัวคั่นกับส่วนที่ไม่ใช่ไทย ต้องคงไว้
      var tail = m.match(/\s*$/)[0];
      var v = d[m.slice(0, m.length - tail.length)];
      if (v === undefined) return m;
      hit = true;
      return v + tail;
    });
    return hit ? lead + out + trail : s;
  }

  function translateEl(el) {
    if (!el || el.nodeType !== 1) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (!el.hasAttribute(a)) continue;
      var v = el.getAttribute(a), n = tr(v);
      if (n !== v) el.setAttribute(a, n);
    }
    // ป้ายบนปุ่ม <input type=button|submit|reset value="...">
    if (el.tagName === "INPUT" && /^(button|submit|reset)$/i.test(el.type || "")) {
      var vv = el.value, nn = tr(vv);
      if (nn !== vv) el.value = nn;
    }
  }

  /* เดินทั้งกิ่ง แปล text node + attribute
   * ใช้ TreeWalker เพราะเร็วกว่า querySelectorAll("*") มากบนตารางใหญ่ๆ */
  function walk(root) {
    if (!root || !dict()) return;
    if (root.nodeType === 3) { trTextNode(root); return; }
    if (root.nodeType !== 1) return;

    translateEl(root);
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function (n) {
        if (n.nodeType === 1) {
          if (SKIP_TAG[n.tagName]) return NodeFilter.FILTER_REJECT;
          if (n.hasAttribute("data-no-i18n") || n.isContentEditable) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
        return THAI.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    var n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 1) translateEl(n);
      else trTextNode(n);
    }
  }

  function trTextNode(n) {
    if (!THAI.test(n.nodeValue)) return;
    var p = n.parentNode;
    if (p && p.nodeType === 1 && (SKIP_TAG[p.tagName] || p.isContentEditable)) return;
    var v = tr(n.nodeValue);
    // เขียนเฉพาะตอนที่เปลี่ยนจริง — กัน MutationObserver วนไม่จบ
    if (v !== n.nodeValue) n.nodeValue = v;
  }

  function translateAll() {
    if (!dict()) return;
    if (document.title) {
      var t = tr(document.title);
      if (t !== document.title) document.title = t;
    }
    walk(document.body);
  }

  function startObserver() {
    if (observer || !window.MutationObserver) return;
    observer = new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i];
        if (r.type === "characterData") { trTextNode(r.target); continue; }
        if (r.type === "attributes") { translateEl(r.target); continue; }
        for (var j = 0; j < r.addedNodes.length; j++) walk(r.addedNodes[j]);
      }
    });
    observer.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS,
    });
  }

  /* alert/confirm/prompt ไม่ผ่าน DOM ต้องครอบเอง */
  function wrapDialogs() {
    ["alert", "confirm", "prompt"].forEach(function (fn) {
      var orig = window[fn];
      if (typeof orig !== "function" || orig.__i18n) return;
      var wrapped = function (msg) {
        var a = [].slice.call(arguments);
        if (typeof a[0] === "string") a[0] = tr(a[0]);
        if (fn === "prompt" && typeof a[1] === "string") a[1] = tr(a[1]);
        return orig.apply(window, a);
      };
      wrapped.__i18n = true;
      try { window[fn] = wrapped; } catch (e) {}
    });
  }

  /* เปิดชั้นแปลอัตโนมัติของหน้านี้ — เรียกครั้งเดียวตอนโหลดหน้า
   * ปลอดภัยถ้าเรียกก่อน DOM พร้อม (รอ DOMContentLoaded ให้เอง) */
  function auto() {
    autoOn = true;
    mountAll();                       // วางปุ่มสลับภาษาให้ทุกหน้า
    if (lang !== "en") return;         // ภาษาไทย = ของเดิม ไม่ต้องทำอะไร
    wrapDialogs();
    function go() { translateAll(); startObserver(); }
    if (document.readyState === "loading") {
      // เริ่มดักตั้งแต่ยังโหลดไม่เสร็จ จะได้ไม่เห็นข้อความไทยแวบก่อนแปล
      startObserver();
      document.addEventListener("DOMContentLoaded", go);
    } else go();
  }

  // วางปุ่มสลับภาษาลงทุกกล่องที่แปะ [data-lang-switch] ไว้
  function mountAll() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountAll);
      return;
    }
    var boxes = document.querySelectorAll("[data-lang-switch]:not(.lang-switch)");
    for (var i = 0; i < boxes.length; i++) mountSwitch(boxes[i]);
    watchSideFoot();
  }

  /* ลิ้นชักเมนูมือถือ: แถบล่าง (ปุ่มภาษา · ชื่อ · ออกจากระบบ) ลอยทับท้ายรายการเมนู (26 ต.ค. 2026)
   * หน้างาน: "ผมให้แก้ใช้กับโทรศัพท์ได้ ... เช็คทุกจุด" — .nav เผื่อที่ล่างไว้ 120px ตายตัว แต่แถบล่างสูง ~200px+
   * (ปุ่มภาษาที่ไฟล์นี้ใส่ + คำคม) → "เปิดบนมือถือ (QR)" / "กลับหน้าหลัก" จมใต้แถบ กดไม่ได้
   * วัดความสูงจริงลง --side-foot-h ให้ style.css ใช้ — ทุกหน้าที่มีลิ้นชักโหลดไฟล์นี้อยู่แล้ว */
  function watchSideFoot() {
    var foot = document.querySelector(".sidebar .sidebar-foot");
    if (!foot || !window.ResizeObserver) return;
    new ResizeObserver(function () {
      document.documentElement.style.setProperty("--side-foot-h", foot.offsetHeight + "px");
    }).observe(foot);
  }

  return {
    get lang() { return lang; },
    langs: LANGS, t: t, apply: apply, setLang: setLang,
    onChange: onChange, href: href, mountSwitch: mountSwitch,
    auto: auto, tr: tr, translate: translateAll,
  };
})();
