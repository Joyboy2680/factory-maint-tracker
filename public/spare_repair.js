/* ===== Spare Part — ส่งซ่อม / Calibration (28 พ.ย. 2026) =====
 * Thai SIIX Application ©2026 Copyright; Developer: NONNYA AUTOMATION
 * หน้างาน: "Spare Part เพิ่มหน้าส่งไป ซ่อมหรือ Calibration ปรับให้ง่ายและดูเหมาะสม"
 * - โหลดหลัง spare.js — ใช้ $ api escapeHtml imgTag spToast spareConfirm canEditSpare isLeadSpare myName PARTS loadParts ของหน้านั้น
 * - ใบส่ง: เลือกของจากคลัง (หรือพิมพ์ชื่อเองถ้าไม่มีในคลัง) · จำนวน · ส่งไปที่ · อาการ · นัดรับคืน · ติ๊ก "หักออกจากคลัง" (ของในคลังส่งไป)
 * - รับคืน: ใช้ได้ / ไม่ผ่าน / ตัดจำหน่าย · ใช้ได้ + อะไหล่ในคลัง = ติ๊ก "เข้าคลัง" · Calibration ผ่าน = ตั้งรอบถัดไป
 * - รายการ: กำลังส่ง (เกินนัดขึ้นแดง) / ได้คืนแล้ว / ยกเลิก / ทั้งหมด · ซ่อม / Calibration · ค้นหา
 * - ด้านบน: ของที่ใกล้ถึงรอบ Calibration (≤ 30 วัน หรือเลยแล้ว) แตะ = ส่ง Calibration รอบใหม่ (เติมของให้)
 * server = spare.js /api/spare/repairs · ดู docs/spare.md หัวข้อ "ส่งซ่อม / Calibration" */
(function () {
  let REPS = [], RP_ST = "sent", RP_KIND = "", RP_Q = "";
  let F = null;        // ใบส่งที่กำลังกรอก { kind, part, free, take }
  let B = null;        // ใบรับคืนที่กำลังกรอก { r, result }
  const DAY = 864e5;
  const p2 = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const TH_M = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
  const thD = (v) => { if (!v) return ""; const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + "T00:00:00") : new Date(v); return isNaN(d) ? "" : `${d.getDate()} ${TH_M[d.getMonth()]} ${String(d.getFullYear() + 543).slice(2)}`; };   // ปี พ.ศ. ทั้งสองภาษา (กติกาเดียวกับทั้งระบบ)
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const daysTo = (v) => Math.round((new Date(v + "T00:00:00") - today0()) / DAY);       // + = อีกกี่วัน · − = เลยมากี่วัน
  const daysSince = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / DAY));
  const KIND = { repair: { ic: "🔧", th: "ซ่อม" }, cal: { ic: "📏", th: "Calibration" } };
  const RES = { repair: { ok: "✅ ซ่อมได้ ใช้ได้", ng: "❌ ซ่อมไม่ได้", scrap: "🗑 ตัดจำหน่าย" }, cal: { ok: "✅ ผ่าน Calibration", ng: "❌ ไม่ผ่าน", scrap: "🗑 ตัดจำหน่าย" } };
  const late = (r) => r.status === "sent" && r.due && daysTo(r.due) < 0;
  const post = (url, body) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const showErr = (id, m) => { $(id).textContent = m || ""; };
  /* ข้อความที่ประกอบกับตัวเลข/วันที่ — ตัวแปลอัตโนมัติแปลทีละคำแล้วได้ "anymore 7 day" จึงเขียนอังกฤษเองตอน EN */
  const L = (th, en) => (window.I18N && I18N.lang === "en" ? en : th);
  const dN = (n) => L(n + " วัน", n + (n === 1 ? " day" : " days"));
  const who = (n) => `<span data-no-i18n>${escapeHtml(n || "-")}</span>`;

  /* ---------- โหลด + วาดรายการ ---------- */
  window.loadRepairs = async function () {
    try { const r = await api("/api/spare/repairs"); if (Array.isArray(r)) REPS = r; } catch {}
    renderRepairs();
  };
  // รอบ Calibration — ใบล่าสุดที่ผ่านของแต่ละชิ้น (อะไหล่ในคลังเทียบด้วย id · พิมพ์เองเทียบรหัส+ชื่อ) · ส่งรอบใหม่ไปแล้ว = ไม่ขึ้น
  function calDue() {
    const keyOf = (r) => r.partId ? "P" + r.partId : "F" + (r.item || "") + "|" + (r.name || "");
    const last = new Map();
    REPS.filter((r) => r.kind === "cal" && r.status !== "cancel").forEach((r) => { const k = keyOf(r); if (!last.has(k) || last.get(k).id < r.id) last.set(k, r); });
    return [...last.values()].filter((r) => r.status === "back" && r.result === "ok" && r.calNext && daysTo(r.calNext) <= 30)
      .sort((a, b) => a.calNext.localeCompare(b.calNext));
  }
  function card(r) {
    const k = KIND[r.kind] || KIND.repair, can = canEditSpare();
    let when = "", cls = "s-" + r.status;
    if (r.status === "sent") {
      const n = daysSince(r.sentAt);
      when = n ? L(`ส่งไปแล้ว ${n} วัน`, `Out for ${dN(n)}`) : L("ส่งไปวันนี้", "Sent today");
      if (r.due) { const d = daysTo(r.due); when += d < 0 ? ` · <b class="rp-late">${L(`เกินนัด ${-d} วัน`, `Overdue by ${dN(-d)}`)}</b>` : d === 0 ? ` · <b class="rp-soon">${L("นัดรับคืนวันนี้", "Due back today")}</b>` : ` · ${L(`นัดรับคืน ${thD(r.due)} (อีก ${d} วัน)`, `Due back ${thD(r.due)} (in ${dN(d)})`)}`; }
      if (late(r)) cls += " late";
    } else if (r.status === "back") {
      cls += " r-" + r.result;
      when = `${L("ได้คืน", "Returned")} ${thD(r.backAt)} · ${(RES[r.kind] || RES.repair)[r.result] || ""}${r.stocked ? ` · ${L("เข้าคลัง", "into stock")} ${r.stocked}` : ""}${r.calNext ? ` · ${L("รอบถัดไป", "next due")} ${thD(r.calNext)}` : ""}`;
    } else when = `${L("ยกเลิก", "Cancelled")} ${thD(r.backAt)}${r.backBy ? ` ${L("โดย", "by")} ${who(r.backBy)}` : ""}${r.stocked ? ` · ${L("คืนเข้าคลัง", "returned to stock")} ${r.stocked}` : ""}`;
    return `<div class="rp-card k-${r.kind} ${cls}" data-id="${r.id}">
      ${imgTag(r.img, "rp-img", k.ic)}
      <div class="rp-info">
        <div class="rp-l1"><span class="rp-kind k-${r.kind}">${k.ic} ${k.th}</span>${r.item ? `<span class="rp-code" data-no-i18n>${escapeHtml(r.item)}</span>` : ""}<b class="rp-qty">×${r.qty}</b></div>
        <div class="rp-name" data-no-i18n>${escapeHtml(r.name || r.item)}</div>
        <div class="rp-meta">🏢 <span data-no-i18n>${escapeHtml(r.vendor)}</span> · ${L("ส่ง", "sent")} ${thD(r.sentAt)} ${L("โดย", "by")} ${who(r.sentBy)}${r.took ? ` · ${L("หักจากคลัง", "taken from stock")} ${r.took}` : ""}</div>
        ${r.reason ? `<div class="rp-why" data-no-i18n>${escapeHtml(r.reason)}</div>` : ""}
        ${r.backNote ? `<div class="rp-why" data-no-i18n>↩ ${escapeHtml(r.backNote)}</div>` : ""}
        <div class="rp-when">${when}</div>
      </div>
      ${r.status === "sent" && can ? `<div class="rp-acts">
        <button type="button" class="btn-primary rp-back" data-back="${r.id}">📥 รับคืน</button>
        <button type="button" class="btn-ghost rp-cancel" data-cancel="${r.id}">ยกเลิก</button></div>` : ""}
    </div>`;
  }
  function renderRepairs() {
    const box = $("rpList"); if (!box) return;
    const sent = REPS.filter((r) => r.status === "sent");
    const due = calDue();
    $("rpSum").innerHTML = `
      <div class="sp-kpi"><b>${sent.filter((r) => r.kind === "repair").length}</b><span>🔧 กำลังส่งซ่อม</span></div>
      <div class="sp-kpi"><b>${sent.filter((r) => r.kind === "cal").length}</b><span>📏 กำลัง Calibration</span></div>
      <div class="sp-kpi${sent.some(late) ? " rp-kbad" : ""}"><b>${sent.filter(late).length}</b><span>เกินนัดรับคืน</span></div>
      <div class="sp-kpi${due.length ? " rp-kwarn" : ""}"><b>${due.length}</b><span>ใกล้ถึงรอบ Calibration</span></div>`;
    const dBox = $("rpCalDue");
    dBox.hidden = !due.length;
    dBox.innerHTML = due.length ? `<div class="rp-due-h">📅 ใกล้ถึงรอบ Calibration <small>(ภายใน 30 วัน)</small></div>` + due.map((r) => {
      const d = daysTo(r.calNext);
      return `<button type="button" class="rp-due-i${d < 0 ? " over" : ""}" data-again="${r.id}" ${canEditSpare() ? "" : "disabled"}>
        <span class="t" data-no-i18n>${escapeHtml(r.name || r.item)}${r.item && r.name ? ` · ${escapeHtml(r.item)}` : ""}</span>
        <span class="w">${d < 0 ? L(`เลยรอบมา ${-d} วัน`, `Overdue by ${dN(-d)}`) : d === 0 ? L("ถึงรอบวันนี้", "Due today") : L(`อีก ${d} วัน`, `in ${dN(d)}`)} · ${thD(r.calNext)}</span>
        ${canEditSpare() ? `<span class="go">ส่ง Calibration →</span>` : ""}</button>`;
    }).join("") : "";
    const n = (f) => REPS.filter(f).length;
    const kOk = (r) => !RP_KIND || r.kind === RP_KIND;
    $("rpChips").innerHTML = [["sent", "กำลังส่ง"], ["late", "⚠ เกินนัด"], ["back", "ได้คืนแล้ว"], ["cancel", "ยกเลิก"], ["", "ทั้งหมด"]]
      .map(([v, t]) => `<button type="button" class="sp-chip${RP_ST === v ? " on" : ""}${v === "late" ? " sp-chip-out" : ""}" data-st="${v}">${t} <b>${n((r) => kOk(r) && (v === "late" ? late(r) : !v || r.status === v))}</b></button>`).join("")
      + `<span class="sp-chip-sep"></span>`
      + [["", "ทุกแบบ"], ["repair", "🔧 ซ่อม"], ["cal", "📏 Calibration"]].map(([v, t]) => `<button type="button" class="sp-chip${RP_KIND === v ? " on" : ""}" data-kd="${v}">${t}</button>`).join("");
    const q = RP_Q.trim().toLowerCase();
    const hit = (r) => !q || [r.item, r.name, r.vendor, r.sentBy, r.reason, r.backNote].some((x) => String(x || "").toLowerCase().includes(q));
    const list = REPS.filter((r) => kOk(r) && hit(r) && (RP_ST === "late" ? late(r) : !RP_ST || r.status === RP_ST))
      .sort((a, b) => RP_ST === "sent" || RP_ST === "late" ? (late(b) - late(a)) || String(a.due || "9").localeCompare(String(b.due || "9")) || a.id - b.id : b.id - a.id);
    box.innerHTML = list.length ? list.map(card).join("")
      : `<div class="empty-msg">${REPS.length ? "ไม่มีรายการตามที่เลือก" : "ยังไม่มีของที่ส่งซ่อม / Calibration — กดปุ่มด้านบนเพื่อส่ง"}</div>`;
    document.querySelectorAll(".rp-add").forEach((b) => { b.hidden = !canEditSpare(); });
  }

  /* ---------- ใบส่ง ---------- */
  function openSend(kind, from) {
    const part = from && from.partId ? PARTS.find((p) => p.id === from.partId) || null : null;
    F = { kind: kind === "cal" ? "cal" : "repair", part, free: !!(from && !from.partId), take: false };
    $("rpQ").value = ""; $("rpHits").innerHTML = "";
    $("rpItem").value = from && !from.partId ? from.item || "" : ""; $("rpName").value = from && !from.partId ? from.name || "" : "";
    $("rpQty").value = from ? from.qty || 1 : 1;
    $("rpVendor").value = from ? from.vendor || "" : "";
    $("rpReason").value = ""; $("rpDue").value = "";
    $("rpBy").textContent = myName() ? "ผู้ส่ง: " + myName() : "";
    $("rpVendorList").innerHTML = [...new Set(REPS.map((r) => r.vendor).filter(Boolean))].slice(0, 30).map((v) => `<option value="${escapeHtml(v)}">`).join("");
    F.take = F.kind === "cal" && !!part && part.qty > 0;   // Calibration ของในคลัง (เครื่องมือวัด) = หักออกก่อน · ส่งซ่อม = ของที่ถอดจากเครื่อง ไม่ได้อยู่ในคลัง
    showErr("rpErr", "");
    syncSend();
    $("rpModal").classList.remove("hidden");
    if (!part && !F.free && matchMedia("(pointer:fine)").matches) setTimeout(() => $("rpQ").focus(), 60);
  }
  function syncSend() {
    const cal = F.kind === "cal", p = F.part;
    $("rpTitle").textContent = cal ? "ส่ง Calibration" : "ส่งซ่อม";
    $("rpKind").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.k === F.kind));
    $("rpVendorH").textContent = cal ? "ส่ง Calibration ที่" : "ส่งซ่อมที่";
    $("rpReasonH").innerHTML = (cal ? "หมายเหตุ" : "อาการเสีย") + " <small>(ไม่บังคับ)</small>";
    $("rpReason").placeholder = cal ? "เช่น ครบรอบ 1 ปี · ค่าเพี้ยน" : "เช่น มอเตอร์ไม่หมุน · เสียงดัง";
    $("rpPicked").innerHTML = p ? `<div class="rp-picked">${imgTag(p.img, "rp-img", "📦")}
        <div class="rp-info"><div class="rp-code" data-no-i18n>${escapeHtml(p.item)}</div><div class="rp-name" data-no-i18n>${escapeHtml(p.name)}</div>
        <div class="rp-meta">คลังมี <b>${p.qty}</b></div></div>
        <button type="button" class="btn-ghost rp-unpick" id="rpUnpick">เปลี่ยน</button></div>` : "";
    $("rpPickBox").hidden = !!p;
    $("rpFree").hidden = !F.free;
    $("rpFreeTg").textContent = F.free ? "เลือกจากคลังแทน" : "ไม่มีในคลัง — พิมพ์ชื่อเอง";
    $("rpQ").hidden = F.free; $("rpHits").hidden = F.free;
    $("rpTakeBox").hidden = !p;
    $("rpTake").checked = !!F.take;
    $("rpTakeTxt").textContent = p ? `หักออกจากคลัง (ของในคลังส่งไป · คลังมี ${p.qty})` : "";
  }
  function drawHits() {
    const q = $("rpQ").value.trim().toLowerCase();
    if (!q) { $("rpHits").innerHTML = ""; return; }
    const hits = PARTS.filter((p) => !p.retired && partHit(p, q)).slice(0, 8);
    $("rpHits").innerHTML = hits.length ? hits.map((p) => `<button type="button" class="rp-hit" data-pick="${p.id}">${imgTag(p.img, "rp-img sm", "📦")}
        <span class="rp-info"><span class="rp-code" data-no-i18n>${escapeHtml(p.item)}</span><span class="rp-name" data-no-i18n>${escapeHtml(p.name)}</span></span><span class="rp-hq">คลัง ${p.qty}</span></button>`).join("")
      : `<div class="rp-nohit">ไม่พบในคลัง — แตะ "ไม่มีในคลัง — พิมพ์ชื่อเอง"</div>`;
  }
  async function sendGo() {
    const btn = $("rpGo"); if (btn.disabled) return;
    const qty = parseInt($("rpQty").value, 10) || 0;
    const body = { kind: F.kind, qty, vendor: $("rpVendor").value.trim(), reason: $("rpReason").value.trim(), due: $("rpDue").value, take: !!(F.part && $("rpTake").checked) };
    if (F.part) body.partId = F.part.id; else { body.item = $("rpItem").value.trim(); body.name = $("rpName").value.trim(); }
    if (!F.part && !body.name && !body.item) return showErr("rpErr", F.free ? "ใส่ชื่อของที่ส่ง" : "เลือกของจากคลัง หรือแตะ \"ไม่มีในคลัง — พิมพ์ชื่อเอง\"");
    if (qty <= 0) return showErr("rpErr", "ใส่จำนวน");
    if (body.take && qty > F.part.qty) return showErr("rpErr", `ในคลังมีไม่พอ (มี ${F.part.qty}) — เอาติ๊ก "หักออกจากคลัง" ออกถ้าเป็นของที่ถอดจากเครื่อง`);
    if (!body.vendor) { showErr("rpErr", F.kind === "cal" ? "ใส่ที่ส่ง Calibration (บริษัท / หน่วยงาน)" : "ใส่ที่ส่งซ่อม (บริษัท / ร้าน / แผนก)"); $("rpVendor").focus(); return; }
    const t = btn.textContent; btn.disabled = true; btn.textContent = "กำลังบันทึก…"; showErr("rpErr", "");
    try {
      const r = await post("/api/spare/repairs", body);
      if (!r || !r.ok) return showErr("rpErr", (r && r.error) || "บันทึกไม่สำเร็จ");
      $("rpModal").classList.add("hidden");
      spToast(`✓ บันทึก${F.kind === "cal" ? "ส่ง Calibration" : "ส่งซ่อม"}แล้ว${body.take ? ` · หักจากคลัง ${qty}` : ""}`, "ok");
      RP_ST = "sent";
      if (body.take) { await loadParts(); }
      await window.loadRepairs();
    } catch (e) { showErr("rpErr", e.message || "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
    finally { btn.disabled = false; btn.textContent = t; }
  }

  /* ---------- รับคืน ---------- */
  function openBack(r) {
    const p = r.partId ? PARTS.find((x) => x.id === r.partId) : null;
    B = { r, p, result: "ok" };
    $("rbTitle").textContent = r.kind === "cal" ? "รับคืนจาก Calibration" : "รับคืนจากซ่อม";
    $("rbPart").innerHTML = `${imgTag(r.img, "rp-img", KIND[r.kind].ic)}<div class="rp-info">${r.item ? `<div class="rp-code" data-no-i18n>${escapeHtml(r.item)}</div>` : ""}
      <div class="rp-name" data-no-i18n>${escapeHtml(r.name || r.item)} <b>×${r.qty}</b></div>
      <div class="rp-meta">🏢 <span data-no-i18n>${escapeHtml(r.vendor)}</span> · ${L("ส่ง", "sent")} ${thD(r.sentAt)} (${dN(daysSince(r.sentAt))})</div></div>`;
    const lab = RES[r.kind] || RES.repair;
    $("rbRes").querySelectorAll("button").forEach((b) => { b.textContent = lab[b.dataset.r]; });
    $("rbStockQty").value = r.qty; $("rbStockQty").max = r.qty; $("rbStock").checked = true;
    const nx = new Date(); nx.setFullYear(nx.getFullYear() + 1); $("rbCalNext").value = ymd(nx);
    $("rbNote").value = ""; showErr("rbErr", "");
    syncBack();
    $("rbModal").classList.remove("hidden");
  }
  function syncBack() {
    $("rbRes").querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.r === B.result));
    $("rbStockBox").hidden = !(B.result === "ok" && B.p);
    $("rbCalBox").hidden = !(B.result === "ok" && B.r.kind === "cal");
  }
  async function backGo() {
    const btn = $("rbGo"); if (btn.disabled) return;
    const body = { result: B.result, note: $("rbNote").value.trim(), stock: !$("rbStockBox").hidden && $("rbStock").checked,
      stockQty: parseInt($("rbStockQty").value, 10) || B.r.qty, calNext: $("rbCalNext").value };
    if (!$("rbCalBox").hidden && !body.calNext) return showErr("rbErr", "ใส่วันรอบ Calibration ถัดไป");
    const t = btn.textContent; btn.disabled = true; btn.textContent = "กำลังบันทึก…"; showErr("rbErr", "");
    try {
      const r = await post(`/api/spare/repairs/${B.r.id}/back`, body);
      if (!r || !r.ok) return showErr("rbErr", (r && r.error) || "บันทึกไม่สำเร็จ");
      $("rbModal").classList.add("hidden");
      spToast(`✓ รับคืนแล้ว${r.repair && r.repair.stocked ? ` · เข้าคลัง ${r.repair.stocked}` : ""}`, "ok");
      if (body.stock) await loadParts();
      await window.loadRepairs();
    } catch (e) { showErr("rbErr", e.message || "ติดต่อเซิร์ฟเวอร์ไม่ได้ — เช็คสัญญาณ Wi-Fi แล้วลองใหม่"); }
    finally { btn.disabled = false; btn.textContent = t; }
  }
  async function cancelRep(r) {
    const ok = await spareConfirm({ icon: "↩", title: "ยกเลิกใบส่ง", message: `ยกเลิกใบ${r.kind === "cal" ? "ส่ง Calibration" : "ส่งซ่อม"} "${r.name || r.item}" ใช่ไหม?${r.took ? `\n\nระบบจะคืนเข้าคลัง ${r.took} ชิ้น` : ""}`, okText: "ยกเลิกใบนี้", cancelText: "ไม่ใช่", danger: true });
    if (!ok) return;
    try {
      const j = await post(`/api/spare/repairs/${r.id}/cancel`, {});
      if (!j || !j.ok) { await spareConfirm({ icon: "🔒", title: "ทำรายการไม่ได้", message: (j && j.error) || "ไม่สำเร็จ", okText: "เข้าใจแล้ว", cancelText: null }); return; }
      if (r.took) await loadParts();
      await window.loadRepairs();
    } catch (e) { spToast(e.message || "ติดต่อเซิร์ฟเวอร์ไม่ได้", "bad"); }
  }

  /* ---------- ผูกปุ่ม ---------- */
  function init() {
    if (!$("view-repair")) return;
    document.querySelectorAll(".rp-add").forEach((b) => { b.onclick = () => openSend(b.dataset.kind); });
    $("rpExport").onclick = () => window.open(withZone("/api/spare/export?only=repair"), "_blank");   // ชีตเดียว — ปุ่ม Export ของหน้าคลังมีชีตนี้ต่อท้ายด้วย
    $("rpSearch").addEventListener("input", (e) => { RP_Q = e.target.value; renderRepairs(); });
    $("rpChips").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.st != null) RP_ST = b.dataset.st; else if (b.dataset.kd != null) RP_KIND = b.dataset.kd;
      renderRepairs();
    });
    $("rpList").addEventListener("click", (e) => {
      const bb = e.target.closest("[data-back]"), bc = e.target.closest("[data-cancel]");
      if (bb) { const r = REPS.find((x) => x.id === +bb.dataset.back); if (r) openBack(r); }
      else if (bc) { const r = REPS.find((x) => x.id === +bc.dataset.cancel); if (r) cancelRep(r); }
      else { const img = e.target.closest("img.rp-img"); if (img) openLightbox(img.src); }
    });
    $("rpCalDue").addEventListener("click", (e) => {
      const b = e.target.closest("[data-again]"); if (!b) return;
      const r = REPS.find((x) => x.id === +b.dataset.again); if (r) openSend("cal", r);
    });
    // ใบส่ง
    $("rpKind").addEventListener("click", (e) => {
      const b = e.target.closest("[data-k]"); if (!b || b.dataset.k === F.kind) return;
      F.kind = b.dataset.k; F.take = F.kind === "cal" && !!F.part && F.part.qty > 0; syncSend();
    });
    $("rpQ").addEventListener("input", drawHits);
    $("rpQ").addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return; e.preventDefault();
      const v = $("rpQ").value.trim(), m = /\/p\/(\d+)/.exec(v);   // สแกน QR ป้ายอะไหล่ (…/p/<id>)
      const one = m ? PARTS.find((p) => p.id === +m[1]) : (PARTS.find((p) => p.item.toLowerCase() === v.toLowerCase()) || null);
      const hs = $("rpHits").querySelectorAll("[data-pick]");
      const p = one || (hs.length === 1 ? PARTS.find((x) => x.id === +hs[0].dataset.pick) : null);
      if (p) { F.part = p; F.take = F.kind === "cal" && p.qty > 0; syncSend(); }
    });
    $("rpHits").addEventListener("click", (e) => {
      const b = e.target.closest("[data-pick]"); if (!b) return;
      F.part = PARTS.find((p) => p.id === +b.dataset.pick) || null; F.take = F.kind === "cal" && !!F.part && F.part.qty > 0; syncSend();
    });
    $("rpPicked").addEventListener("click", (e) => { if (e.target.closest("#rpUnpick")) { F.part = null; F.take = false; syncSend(); setTimeout(() => $("rpQ").focus(), 30); } });
    $("rpFreeTg").onclick = () => { F.free = !F.free; F.part = null; F.take = false; syncSend(); setTimeout(() => (F.free ? $("rpName") : $("rpQ")).focus(), 30); };
    $("rpTake").onchange = (e) => { F.take = e.target.checked; };
    $("rpMinus").onclick = () => { $("rpQty").value = Math.max(1, (parseInt($("rpQty").value, 10) || 1) - 1); };
    $("rpPlus").onclick = () => { $("rpQty").value = (parseInt($("rpQty").value, 10) || 0) + 1; };
    $("rpDueQuick").addEventListener("click", (e) => { const b = e.target.closest("[data-d]"); if (!b) return; const d = new Date(); d.setDate(d.getDate() + +b.dataset.d); $("rpDue").value = ymd(d); });
    $("rpGo").onclick = sendGo;
    // รับคืน
    $("rbRes").addEventListener("click", (e) => { const b = e.target.closest("[data-r]"); if (!b) return; B.result = b.dataset.r; syncBack(); });
    $("rbCalQuick").addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (!b) return; const d = new Date(); d.setMonth(d.getMonth() + +b.dataset.m); $("rbCalNext").value = ymd(d); });
    $("rbGo").onclick = backGo;
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
