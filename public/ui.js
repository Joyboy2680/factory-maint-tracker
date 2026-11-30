/* กล่องโต้ตอบกลางของเว็บ — ใช้แทน alert() / confirm() / prompt() ของเบราว์เซอร์
 *
 * ⚠ ห้ามใช้ alert/confirm/prompt ดิบในหน้าไหนอีก
 *   ของเบราว์เซอร์หน้าตาคนละเรื่องกับเว็บ (ฟอนต์ระบบ ปุ่มอังกฤษ ธีมมืดไม่ติด) และบนมือถือ
 *   มันขึ้นทับทั้งจอ ปิดยาก — หน้างานทักมาแล้วว่า "POPUP กลับไปเป็นของเว็บ"
 *   (ข้อยกเว้นเดียว: i18n.auto() ห่อ alert/confirm/prompt ไว้แปลภาษาอยู่ ถ้ามีของเก่าหลงเหลือ)
 *
 * แยกออกมาจาก app.js เมื่อ 3 ก.ย. 2026 ตอนหน้า Fixture ต้องใช้ชุดเดียวกัน
 * (เหตุผลเดียวกับที่แยก shots.js / appver.js ออกมา — ก๊อปไปอีกชุดคือหนี้ที่ไม่ควรก่อ)
 *
 * หน้าไหนจะใช้: โหลด ui.js **ก่อน** ไฟล์ JS ของหน้านั้น และต้องโหลด admin.css ด้วย
 * (คลาส .nice-* อยู่ในนั้น ส่วนสีธีมมืดอยู่ใน style.css)
 *
 *   await niceConfirm({icon,title,message,items,okText,cancelText,danger})  -> true/false
 *   await niceAlert({icon,title,message})                                   -> true
 *   await askCode({title,subject,hint,verify,reveal,scan,qrFirst,icon,placeholder,errText})
 *                                                                          -> รหัส หรือ null
 *     reveal:true  = โชว์ตัวอักษร (ใช้ตอน "ตั้งรหัสใหม่" คนตั้งควรเห็นสิ่งที่พิมพ์)
 *     scan:true    = มีปุ่ม 📷 QR ให้ด้วย (ต้องโหลด jsQR.min.js ในหน้านั้น)
 *     qrFirst:true = **ซ่อนช่องกรอกรหัส** ให้เหลือแต่ปุ่มกล้องเป็นทางหลัก
 *                    (หน้างานสั่ง 10 ก.ย. 2026 "ไม่มีใครรู้รหัสเลย")
 */

// escapeHtml เป็น global อยู่แล้วทั้ง app.js และ fixture.js — เผื่อหน้าไหนยังไม่มี
if (typeof window.escapeHtml !== "function") {
  window.escapeHtml = (s) => String(s == null ? "" : s)
    .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// กล่องยืนยันสวยๆ (แทน confirm() ของ browser)
function niceConfirm({ title, icon, message, items, imgs, imgsCap, imgsLabel, okText, cancelText, danger }) {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "nice-modal";
    const itemsHtml = items && items.length
      ? `<ul class="nice-list">${items.slice(0, 20).map((t) => `<li>${escapeHtml(t)}</li>`).join("")}${items.length > 20 ? `<li class="nice-more">…และอีก ${items.length - 20} ข้อ</li>` : ""}</ul>`
      : "";
    /* รูปในกล่อง (ไม่บังคับ) — เป็น **ปุ่ม** ไม่ใช่รูปย่อที่โชว์มาพร้อมกล่อง
     * หน้างานสั่ง 4 ก.ย. 2026: กล่องควรโชว์ข้อความก่อน อยากดูรูปค่อยกด
     * (รูปโชว์เลยทำให้กล่องยาวและบังข้อความที่ตั้งใจให้อ่าน)
     * imgsCap = ป้ายว่ารูปไหนเป็นของอะไร (ข้อความเดียวใช้ทั้งชุด หรือ array ทีละรูป)
     *   -- ใบ Fixture ส่ง array มา เพราะรูปในใบเดียวมาจากคนละข้อ (หน้างานทัก 4 ก.ย. 2026
     *      ว่าเปิดรูปจากกล่องหมายเหตุแล้วไม่รู้ว่าอันไหนของอันไหน)
     * imgsLabel = ข้อความบนปุ่ม ไม่ใส่ก็ใช้ "ดูรูปที่แนบไว้" ตามเดิม
     * คนเรียกส่ง src เต็มมาเอง กล่องนี้ไม่รู้จัก path ของรูป · ใส่ data-imgs ตามสัญญาของ
     * shots.js กดแล้วเปิดตัวดูรูปใหญ่ (openGallery) ได้เลย
     * หน้าที่จะใช้ต้องโหลด shots.js + มี markup #lightbox ด้วย ไม่มีก็แค่กดไม่ติด ไม่พัง */
    const imgList = (imgs || []).filter(Boolean);
    const imgsHtml = imgList.length
      ? `<button type="button" class="nice-imgs-btn" data-imgs="${escapeHtml(imgList.join("|"))}"
           ${imgsCap ? `data-cap="${escapeHtml(Array.isArray(imgsCap) ? imgsCap.join("|") : String(imgsCap))}"` : ""}
           title="กดเพื่อดูรูปที่แนบไว้">📷 ${escapeHtml(imgsLabel || "ดูรูปที่แนบไว้")} (${imgList.length})</button>`
      : "";
    box.innerHTML = `<div class="nice-card">
      <div class="nice-head"><span class="nice-icon">${icon || "⚠️"}</span><span class="nice-title">${escapeHtml(title || "ยืนยัน")}</span></div>
      ${message ? `<div class="nice-msg">${escapeHtml(message)}</div>` : ""}
      ${imgsHtml}
      ${itemsHtml}
      <div class="nice-btns">
        ${cancelText === null ? "" : `<button class="nice-cancel">${escapeHtml(cancelText || "ยกเลิก")}</button>`}
        <button class="nice-ok${danger ? " nice-danger" : ""}">${escapeHtml(okText || "ตกลง")}</button>
      </div>
    </div>`;
    document.body.appendChild(box);
    const done = (v) => { box.remove(); resolve(v); };
    const cancelBtn = box.querySelector(".nice-cancel");
    if (cancelBtn) cancelBtn.onclick = () => done(false);
    box.querySelector(".nice-ok").onclick = () => done(true);
    box.onclick = (e) => { if (e.target === box) done(false); };
  });
}

/* กล่องบอกอย่างเดียว (แทน alert) — ปุ่มเดียว ไม่มียกเลิก
 * ค่าเริ่มต้นเป็นไอคอนเตือน เพราะส่วนใหญ่ที่เคยเรียก alert() คือแจ้ง error */
function niceAlert({ title, icon, message, items, imgs, imgsCap, imgsLabel, okText } = {}) {
  return niceConfirm({
    icon: icon || "❌", title: title || "ไม่สำเร็จ", message, items, imgs, imgsCap, imgsLabel,
    okText: okText || "ปิด", cancelText: null,
  });
}

/* กล่องใส่รหัส (แทน prompt) — หน้าตาเดียวกับ niceConfirm
 * verify(code) ต้องคืน true/false (หรือ Promise ของมัน) · คืนรหัสที่ผ่านแล้ว หรือ null ถ้ายกเลิก
 * ตัวกล่องไม่รู้จักกติกาของรหัสเลย คนเรียกเป็นคนตัดสินผ่าน verify — หน้าไหนจะเอาไปใช้กับ
 * รหัสเครื่อง/รหัสพื้นที่/อะไรก็ได้ */
/* icon/placeholder/errText มีไว้ให้ยืมกล่องนี้ไปถามข้อความธรรมดา (เช่น "ตั้งชื่อข้อ")
 * ได้โดยไม่ต้องเขียนกล่องใหม่ — ไม่ใส่ก็ได้หน้าตาเดิมทุกอย่าง */
function askCode({ title, subject, hint, okText, verify, reveal, scan, qrFirst, icon, placeholder, errText }) {
  return new Promise((resolve) => {
    const canScan = !!scan && typeof jsQR !== "undefined";
    /* กล้องสดต้องเป็น secure context — บน http จะขึ้น error ทุกครั้ง ไม่ต้องเอาปุ่มมาหลอกให้กด
     * ส่วนปุ่ม "ถ่ายรูป QR" ใช้ <input capture> ซึ่งทำงานบน http ได้ จึงโชว์เสมอ */
    const canLive = canScan && !!(window.isSecureContext && navigator.mediaDevices
      && navigator.mediaDevices.getUserMedia);
    const hideInput = !!qrFirst && canScan;
    const box = document.createElement("div");
    box.className = "nice-modal";
    box.innerHTML = `<div class="nice-card">
      <div class="nice-head"><span class="nice-icon">${escapeHtml(icon || "🔑")}</span><span class="nice-title">${escapeHtml(title || "ใส่รหัส")}</span></div>
      ${subject ? `<div class="nice-msg"><b>${escapeHtml(subject)}</b></div>` : ""}
      ${hint ? `<div class="nice-msg nice-hint">${escapeHtml(hint)}</div>` : ""}
      ${canScan ? `<!-- ปุ่มเดียว (14 ก.ย. 2026): กล้องสดถ้าเปิดได้ ไม่งั้นเปิดกล้องถ่ายรูป — ดู startLive -->
      <button class="nice-shot">📷 ถ่าย QR</button>
      <input type="file" class="nice-qrfile" accept="image/*" capture="environment" hidden />
      <div class="nice-cam" hidden>
        <video class="nice-video" playsinline></video>
        <div class="nice-hint">หันกล้องไปที่ QR</div>
        <button class="nice-scan-stop">ปิดกล้อง</button>
      </div>` : ""}
      ${hideInput ? `<button class="nice-typelink">พิมพ์รหัสเองแทน</button>` : ""}
      <input type="${reveal ? "text" : "password"}" class="nice-input" inputmode="text" autocomplete="off" placeholder="${escapeHtml(placeholder || "รหัส")}"${hideInput ? " hidden" : ""} />
      <div class="nice-err"></div>
      <div class="nice-btns">
        <button class="nice-cancel">ยกเลิก</button>
        <button class="nice-ok"${hideInput ? " hidden" : ""}>${escapeHtml(okText || "ยืนยัน")}</button>
      </div>
    </div>`;
    document.body.appendChild(box);
    const input = box.querySelector(".nice-input");
    const err = box.querySelector(".nice-err");
    const okBtn = box.querySelector(".nice-ok");
    /* "พิมพ์รหัสเองแทน" — ทางสำรองตอนถ่ายรูปแล้วอ่านไม่ออก หรือตัวที่ยังไม่มีป้าย QR
     * ⚠ **ห้ามตัดทิ้ง** ถึงจะสั่งมาว่าเอาช่องกรอกออก — ป้าย QR ยังไม่ได้พิมพ์ครบทุกตัว
     *   ถ้าไม่มีทางนี้เลย ตัวที่ไม่มีป้ายจะบันทึกใบไม่ได้เลยสักใบ (ดู docs/qr-passcode.md)
     *   ปกติมันซ่อนอยู่ คนที่สแกนได้จะไม่เห็นและไม่ต้องรู้ว่ามีรหัส */
    const typeLink = box.querySelector(".nice-typelink");
    if (typeLink) typeLink.onclick = () => {
      typeLink.hidden = true; input.hidden = false; okBtn.hidden = false; input.focus();
    };

    /* ---------- กล้องสแกน QR (โครงเดียวกับ startPassScan() ของ Daily) ----------
     * QR ฝังลิงก์ที่มี ?k=<โทเคน> อยู่ — สแกนได้แล้วดึง k ออกมาส่งเข้า verify ตัวเดียวกับที่พิมพ์เอง
     * ถ้าอ่านได้เป็นข้อความเปล่า (ไม่ใช่ URL) ก็ลองใช้เป็นรหัสตรง ๆ
     * ⚠ getUserMedia ใช้ได้เฉพาะ https/localhost — เปิดผ่าน http://<ip> ปุ่มนี้จะเปิดกล้องไม่ได้
     *   ทางที่ใช้จริงหน้างานคือส่อง QR ด้วยแอปกล้องของเครื่อง แล้วมันเปิดลิงก์ให้เอง
     *   (ดู docs/https-camera.md) ข้อความ error จึงต้องบอกทางออกนั้นด้วย */
    let stream = null, raf = null;
    const stopCam = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
      const w = box.querySelector(".nice-cam");
      if (w) w.hidden = true;
      const b = box.querySelector(".nice-shot");
      if (b) b.hidden = false;
    };
    const done = (v) => { stopCam(); box.remove(); resolve(v); };
    const go = async () => {
      const code = input.value.trim();
      if (!code) { err.textContent = "ยังไม่ได้ใส่" + (placeholder || "รหัส"); input.focus(); return; }
      okBtn.disabled = true;
      let ok = false;
      try { ok = await verify(code); } catch { ok = false; }
      okBtn.disabled = false;
      if (ok) return done(code);
      err.textContent = errText || "รหัสไม่ถูกต้อง";
      input.select(); input.focus();
    };
    okBtn.onclick = go;
    input.onkeydown = (e) => { if (e.key === "Enter") go(); };
    box.querySelector(".nice-cancel").onclick = () => done(null);
    box.onclick = (e) => { if (e.target === box) done(null); };

    /* ---------- ถ่ายรูป QR แล้วถอดรหัสจากรูป (10 ก.ย. 2026) ----------
     * ทางเดียวที่ใช้ได้จริงบน http — <input capture> เปิดแอปกล้องของเครื่อง ไม่ใช่ getUserMedia
     * (บนคอมมันกลายเป็นกล่องเลือกไฟล์ ซึ่งก็ยังใช้ได้ถ้ามีรูป QR อยู่แล้ว)
     * ⚠ jsQR ไวต่อขนาดภาพมาก — รูปจากมือถือ 4000px กว้าง มักอ่านไม่ออกถ้าไม่ย่อ
     *   จึงไล่ลองหลายขนาด ตัวไหนอ่านออกก่อนก็เอาตัวนั้น */
    const decodeQrFile = (file) => new Promise((resolve) => {
      const fr = new FileReader();
      fr.onerror = () => resolve(null);
      fr.onload = () => {
        const im = new Image();
        im.onerror = () => resolve(null);
        im.onload = () => {
          const cv = document.createElement("canvas");
          const cx = cv.getContext("2d", { willReadFrequently: true });
          const long = Math.max(im.naturalWidth, im.naturalHeight) || 1;
          for (const px of [1400, 900, 2000, 600]) {
            const sc = Math.min(1, px / long);
            cv.width = Math.max(1, Math.round(im.naturalWidth * sc));
            cv.height = Math.max(1, Math.round(im.naturalHeight * sc));
            cx.drawImage(im, 0, 0, cv.width, cv.height);
            let hit = null;
            try { const d = cx.getImageData(0, 0, cv.width, cv.height); hit = jsQR(d.data, d.width, d.height); } catch {}
            if (hit && hit.data) return resolve(hit.data);
          }
          resolve(null);
        };
        im.src = fr.result;
      };
      fr.readAsDataURL(file);
    });
    /* QR ถือลิงก์ที่มี ?k=<โทเคน> — ดึง k ออกมาแล้วส่งเข้า verify ตัวเดียวกับที่พิมพ์เอง
     * อ่านได้เป็นข้อความเปล่าก็ลองใช้เป็นรหัสตรง ๆ (ป้ายรุ่นเก่าบางใบเป็นแบบนั้น) */
    const tryCode = async (raw) => {
      let got = raw;
      try { got = new URL(raw, location.origin).searchParams.get("k") || raw; } catch {}
      okBtn.disabled = true;
      let ok = false;
      try { ok = await verify(got); } catch { ok = false; }
      okBtn.disabled = false;
      return ok ? got : null;
    };
    /* ปุ่ม "📷 ถ่าย QR" ปุ่มเดียว: เปิดกล้องสดได้ (https/localhost) ใช้กล้องสด
     * ไม่ได้ หรือเปิดแล้วพัง -> เปิดกล้องถ่ายรูปของเครื่องแทน (<input capture> ใช้ได้บน http)
     * ⚠ ห้ามตัดทางถ่ายรูปทิ้ง — มือถือหน้างานเปิดผ่าน http ไม่มีกล้องสดให้ใช้ */
    let startLive = null, liveFailed = false;
    if (canScan) {
      const shotBtn = box.querySelector(".nice-shot");
      const qrFile = box.querySelector(".nice-qrfile");
      shotBtn.onclick = () => {
        err.textContent = "";
        if (startLive && !liveFailed) return startLive();
        qrFile.value = ""; qrFile.click();
      };
      qrFile.onchange = async () => {
        const f = qrFile.files && qrFile.files[0];
        if (!f) return;
        const t0 = shotBtn.textContent;
        shotBtn.disabled = true; shotBtn.textContent = "⏳ กำลังอ่าน QR…";
        const raw = await decodeQrFile(f);
        shotBtn.disabled = false; shotBtn.textContent = t0;
        qrFile.value = "";
        if (!raw) {
          err.textContent = "อ่าน QR จากรูปไม่ออก — ถ่ายให้ QR เต็มกรอบและอย่าให้เบลอ แล้วลองใหม่";
          if (typeLink) typeLink.hidden = false;
          return;
        }
        const good = await tryCode(raw);
        if (good) return done(good);
        err.textContent = "QR นี้ใช้กับตัวนี้ไม่ได้ (คนละเครื่อง/คนละพื้นที่)";
      };
    }
    if (canLive) {
      const scanBtn = box.querySelector(".nice-shot");
      const wrap = box.querySelector(".nice-cam");
      const video = box.querySelector(".nice-video");
      box.querySelector(".nice-scan-stop").onclick = stopCam;
      startLive = async () => {
        err.textContent = "";
        scanBtn.hidden = true; wrap.hidden = false;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
          video.srcObject = stream; video.setAttribute("playsinline", true);
          await video.play();
        } catch {
          stopCam();
          // ครั้งหน้ากดปุ่มเดิมจะเปิดกล้องถ่ายรูปแทน (กด click() ต่อทันทีไม่ได้ เบราว์เซอร์กันไว้หลัง await)
          liveFailed = true;
          err.textContent = "เปิดกล้องสดไม่ได้ — กด 📷 ถ่าย QR อีกครั้งเพื่อถ่ายรูป QR แทน";
          return;
        }
        const cv = document.createElement("canvas");
        const cx = cv.getContext("2d", { willReadFrequently: true });
        const tick = async () => {
          if (!stream) return;
          if (video.readyState === video.HAVE_ENOUGH_DATA) {
            cv.width = video.videoWidth; cv.height = video.videoHeight;
            cx.drawImage(video, 0, 0, cv.width, cv.height);
            const img = cx.getImageData(0, 0, cv.width, cv.height);
            const hit = jsQR(img.data, img.width, img.height);
            if (hit && hit.data) {
              let got = hit.data;
              try { got = new URL(hit.data, location.origin).searchParams.get("k") || hit.data; } catch {}
              stopCam();
              okBtn.disabled = true;
              let ok = false;
              try { ok = await verify(got); } catch { ok = false; }
              okBtn.disabled = false;
              if (ok) return done(got);
              err.textContent = "QR นี้ใช้กับตัวนี้ไม่ได้";
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      };
    }
    setTimeout(() => input.focus(), 80);
  });
}
