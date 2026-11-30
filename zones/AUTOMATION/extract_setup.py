# -*- coding: utf-8 -*-
"""ถอดใบ "Setup Requisition" ของ Production ออกเป็น JSON ให้หน้าเว็บ /setup ใช้ (22 ก.ย. 2026)

ต้นฉบับ : Production/Automation/SETUP_NEW/  (30 ต.ค. 2026 — หน้างานวางใบชุดใหม่ไว้ที่นี่ · ไม่มีโฟลเดอร์นี้ = ใช้ Production/Automation/)
          - Setup Requisition for IEE  NEW ใช้ตัวนี้.xls   ICT / FCT / EOL / Run-In / Commu (F-EN-010 / F-EN-011)
          - Setup cutting machine.xls                      MILLING (CM-PS-A016) — มีคอลัมน์ "วิธีการตรวจสอบ" + ข้อลงขนาด/ระยะใช้งาน Router bits
          - Setup machine automation IEE.xls               AUTO2 = ทั้งไลน์ AUTOMATION 2 ใบเดียว 3 แท็บ (F-EN-109) ตรวจก่อนใช้งานอย่างเดียว
          - Production/Automation/Unload.xls               UNLOAD (ไฟล์เดิม)
          - Production/FCT_all_project/FCT all project*.xls FCTALL = ใบขอ Setup ของพื้นที่ FIXTURE (เครื่อง FCT ทุกเครื่อง · 17 พ.ย. 2026)
          - Production/01. Setup requisition for SIS 5G test.xls SIS5G = ใบขอ Setup ของพื้นที่ SIS (เครื่อง 5G Test · 19 พ.ย. 2026)
ผลลัพธ์ : zones/AUTOMATION/setup_forms.json   (setup_req.js อ่านตอนเปิด server)
          ฟอร์มรุ่นก่อนเก็บไว้ที่ zones/AUTOMATION/setup_forms_prev/<extractedAt>.json — ใบขอที่สร้างก่อนเปลี่ยนฟอร์มยังเปิด/Export
          ด้วยฟอร์มที่ตรงกับข้อมูลของมัน (เลขข้อของใบใหม่เลื่อน: FCT ข้อ 3 เดิม Linear bush ตอนนี้ MES)

รัน:  python zones/AUTOMATION/extract_setup.py        (ต้องมี xlrd:  pip install xlrd)
ใบเปลี่ยน Rev. = วางไฟล์ใหม่ทับชื่อเดิม แล้วรันซ้ำ + รีสตาร์ท — ไม่ต้องพิมพ์ข้อใหม่เอง

แท็บ "แบบรวม" ข้าม — หัวใบยังเป็น Rev.00 "xx Dec 2025" (ร่าง ยังไม่ประกาศใช้)
"""
import json, os, re, sys, datetime, shutil
import xlrd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
BASE = os.path.join(ROOT, "Production", "Automation")
SRC_DIRS = [os.path.join(BASE, "SETUP_NEW"), BASE]          # ไล่หาไฟล์ตามลำดับนี้ (ชุดใหม่ก่อน)
OUT = os.path.join(HERE, "setup_forms.json")
PREV_DIR = os.path.join(HERE, "setup_forms_prev")

SHEETS = {"ICT": "ICT", "FCT": "FCT", "EOL": "EOL", "Run-In": "RUNIN", "Commu": "COMMU"}
# ใบที่ Production ตั้งเป็นไฟล์แยก (ไฟล์, แท็บ, รหัสใบ) — Export ใช้ไฟล์ของใบนั้นเอง (forms[].source)
# 20 ต.ค. 2026 หน้างาน: "ผมเพิ่มไฟล์ setup ของ production Unload แล้ว" — ใบ MACHINE UNLOAD มีตารางเดียว ไม่มี Set up check (Master OK/NG)
# 30 ต.ค. 2026 ใบ Cutting machine = เครื่อง MILLING (ตัด PCBA) — ตารางเดียวเหมือน UNLOAD
EXTRA = [("Unload.xls", "Unload", "UNLOAD"), ("Setup cutting machine.xls", "IEE", "MILLING")]
AUTO2_FILE = "Setup machine automation IEE.xls"
# ใบ FCT all project (F-EN-011) ของพื้นที่ FIXTURE (17 พ.ย. 2026) — ใช้กับเครื่อง FCT ทั้งพื้นที่ (Checker no. = เลขเครื่อง/fixture)
# หน้างาน: "อันนี้ใบ setup ในอนาคตอาจจะเปลี่ยน" → หาไฟล์ที่ชื่อขึ้นต้น "FCT all project" (Rev. ไหนก็ได้) · ใช้แท็บแรก (ชื่อแท็บเปลี่ยนตามวันอัปเดต)
FCTALL_DIR = os.path.join(ROOT, "Production", "FCT_all_project")
# ใบขอ Setup ของพื้นที่ SIS (19 พ.ย. 2026) — F-EN-011 "For 5G TEST project : SIS" = เครื่อง 5G Test (SIS5G) เครื่องเดียว
# หน้างานวางไว้ที่ราก Production ("01. Setup requisition for SIS 5G test.xls") — หาไฟล์ที่ชื่อมี "setup requisition for sis"
# ไฟล์มี 2 แท็บ: "ใช้ปัจจุบัน (2)" แท็บสีแดง = ไม่ได้ใช้ · "ใช้ปัจจุบัน" แท็บสีเขียว = ใบที่ใช้จริง 9 ข้อ (มี Switch select model) ตรวจก่อนใช้อย่างเดียว
# หน้างาน 19 พ.ย. 2026: "sheet ต้องใช้เป็นใช้ปัจจุบันสีเขียวไม่ใช่แดงเพราะแดงไม่ได้ใช้" → เลือกแท็บตามชื่อ (ไม่ใช่ลำดับ — วางแท็บใหม่แทรกแล้วไม่หยิบผิด)
SIS_DIR = os.path.join(ROOT, "Production")
SIS_SHEET_NAME = "ใช้ปัจจุบัน"

# ป้ายบนหัวใบ -> ชื่อช่องในระบบ (ใบ ICT / Function checker / Cutting / Automation 2 ใช้คำไม่เหมือนกัน)
LABELS = [
    (r"^date", "date"), (r"^time", "time"),
    (r"^(machine|checker|cutting) no", "machine"), (r"^request by", "requestBy"),
    (r"^from model", "fromModel"), (r"^(to model|model name)", "toModel"),
    (r"^pcb name", "pcbName"), (r"^customer", "customer"),
    (r"^(fixture name|jig cutting name)", "fixtureName"), (r"^s/n", "sn"),
    (r"^program name", "programName"), (r"^rev", "rev"), (r"^software version", "swVersion"),
    (r"^start time", "startTime"), (r"^fi(s)?nish time", "finishTime"), (r"^total time", "totalTime"),
]
UNIT_RE = re.compile(r"^\.?\s*(mm|cm|g|kg|mpa|bar|%|n)\s*\.?$", re.I)
THAI_MARK = re.compile("[ัิ-ฺ็-๎]")       # สระบน/ล่าง วรรณยุกต์ — ไม่กินที่ตามแนวนอน


def find_file(name_test):
    for d in SRC_DIRS:
        if not os.path.isdir(d):
            continue
        fs = [f for f in os.listdir(d) if f.lower().endswith(".xls") and name_test(f)]
        if fs:
            fs.sort(key=lambda f: ("ใช้ตัวนี้" not in f, f))      # ถ้ามีหลายไฟล์ เอาตัวที่เขียนว่า "ใช้ตัวนี้"
            return os.path.join(d, fs[0])
    return None


def src_file():
    p = find_file(lambda f: "setup requisition" in f.lower())
    if not p:
        sys.exit("ไม่เจอไฟล์ Setup Requisition*.xls ใน " + " / ".join(SRC_DIRS))
    return p


def txt(v):
    if isinstance(v, float):
        return str(int(v)) if v == int(v) else str(v)
    return re.sub(r"\s+", " ", str(v or "")).strip()


def label_key(t):
    t = t.rstrip(" :").strip().lower()
    for rx, k in LABELS:
        if re.match(rx, t):
            return k
    return None


def grey(book, sh, r, c):
    """ช่องที่ใบจริงถมเทาไว้ = ไม่ต้องกรอก (เช่น ICT ข้อ Counter ช่อง After use)"""
    try:
        xf = book.xf_list[sh.cell_xf_index(r, c)]
        if xf.background.fill_pattern == 0:
            return False
        rgb = book.colour_map.get(xf.background.pattern_colour_index)
        return bool(rgb) and rgb[0] == rgb[1] == rgb[2] and rgb[0] < 250
    except Exception:
        return False


def merged_text(sh, merged, r, c):
    """ข้อความของกลุ่มช่องที่รวมกัน (เกณฑ์ "อ้างอิงเอกสาร…" เขียนคร่อมหลายแถว หลายบรรทัด)"""
    for (r0, r1, c0, c1) in merged:
        if r0 <= r < r1 and c0 <= c < c1:
            return " ".join(t for t in (txt(sh.cell_value(rr, c0)) for rr in range(r0, r1)) if t)
    return txt(sh.cell_value(r, c))


def colw(sh, c):
    """ความกว้างคอลัมน์ (หน่วยตัวอักษร) — ใช้หาว่าข้อความป้ายกินไปถึงคอลัมน์ไหน"""
    ci = sh.colinfo_map.get(c)
    if ci is not None:
        return ci.width / 256.0
    return float(sh.defcolwidth or 8.43)


def text_w(s, k=1.0):
    """ความกว้างข้อความโดยประมาณ (หน่วยเดียวกับ colw) · k = ขนาดฟอนต์เทียบ 10pt"""
    return len(THAI_MARK.sub("", str(s))) * 1.05 * k + 0.5


def font_k(book, sh, r, c):
    try:
        fnt = book.font_list[book.xf_list[sh.cell_xf_index(r, c)].font_index]
        return max(0.6, min(1.6, fnt.height / 200.0)) * (1.08 if fnt.bold else 1.0)
    except Exception:
        return 1.0


class Grid:
    """ของช่วยอ่านแท็บหนึ่ง: ข้อความ · merge · ความกว้าง"""

    def __init__(self, book, sh, index):
        self.book, self.sh, self.si = book, sh, index
        self.rows = [[txt(sh.cell_value(r, c)) for c in range(sh.ncols)] for r in range(sh.nrows)]
        self.mg = {(r0, c0): (r1 - 1, c1 - 1) for (r0, r1, c0, c1) in sh.merged_cells}
        self.cover = {}
        for (r0, r1, c0, c1) in sh.merged_cells:
            for rr in range(r0, r1):
                for cc in range(c0, c1):
                    self.cover[(rr, cc)] = (r0, c0)

    def t(self, r, c):
        return self.rows[r][c] if r < len(self.rows) and c < len(self.rows[r]) else ""

    def end(self, r, c):
        return self.mg.get((r, c), (r, c))[1]

    def endr(self, r, c):
        return self.mg.get((r, c), (r, c))[0]

    def mid(self, c0, c1):
        """คอลัมน์ที่อยู่ "กลาง" ช่วง c0..c1 ตามความกว้างจริง (ไม่ใช่นับคอลัมน์ — คอลัมน์ใบนี้กว้างไม่เท่ากัน)"""
        ws = [colw(self.sh, c) for c in range(c0, c1 + 1)]
        half, acc = sum(ws) / 2.0, 0.0
        for i, w in enumerate(ws):
            acc += w
            if acc >= half:
                return c0 + i
        return c1

    def width(self, c0, c1):
        return sum(colw(self.sh, c) for c in range(c0, c1 + 1))

    def xf(self, r, c):
        try:
            return self.book.xf_list[self.sh.cell_xf_index(r, c)]
        except Exception:
            return None

    def bb(self, r, c):
        """มีเส้นใต้ช่อง (bottom border) — ใบวาดเส้นให้เขียนค่าไว้ตรงไหน = เส้นนั้น"""
        x = self.xf(r, c)
        return bool(x and x.border.bottom_line_style)

    def line_run(self, r, c0, c1):
        """เส้นใต้ช่วงแรกที่ต่อกันในแถว r ระหว่าง c0..c1 → (เริ่ม, จบ) หรือ None"""
        c = c0
        while c <= c1 and not self.bb(r, c):
            c += 1
        if c > c1:
            return None
        e = c
        while e + 1 <= c1 and self.bb(r, e + 1):
            e += 1
        return (c, e)

    def gap(self, r, g0, g1):
        """ช่วง g0..g1 ที่จะรวมเป็นกล่องเดียวตอน Export — merge เดิมที่อยู่ข้างในทั้งก้อนรวมทับได้
        แต่ห้ามคร่อมขอบ merge เดิม (Excel รวมไม่ได้/รวมเกิน) และห้ามกินหลายแถว"""
        def bad(cc):
            if (r, cc) not in self.cover:
                return False
            r0, c0 = self.cover[(r, cc)]
            r1, c1 = self.mg[(r0, c0)]
            return r0 != r or r1 != r or c0 < g0 or c1 > g1
        while g0 <= g1 and bad(g0):
            r0, c0 = self.cover[(r, g0)]
            g0 = self.mg[(r0, c0)][1] + 1
        for cc in range(g0, g1 + 1):
            if bad(cc):
                g1 = cc - 1
                break
        if g1 < g0:
            return {}
        return {"g0": g0, "g1": g1, "gw": round(self.width(g0, g1), 1), "mid": self.mid(g0, g1)}

    def edge(self):
        """ขอบขวาของใบ = ปลาย merge ของแถบ FOR PRODUCTION (ไม่มี = ปลายช่องสุดท้ายที่มีข้อความ เช่นกล่อง Format no.)"""
        for r, line in enumerate(self.rows):
            for c, t in enumerate(line):
                if t in ("FOR PRODUCTION", "FOR ENGINEER"):
                    return self.end(r, c)
        return max((self.end(r, c) for r, line in enumerate(self.rows) for c, t in enumerate(line) if t), default=0)

    def label_slot(self, r, c, nxt):
        """ตำแหน่งเขียนค่าของป้ายหัวใบ — 30 ต.ค. 2026 หน้างาน: "ข้อมูลที่กรอกให้อยู่กลางๆ ไม่ต้องริม"
        เดิมต่อท้ายป้าย ("Date : 05/10/2026" ชิดป้าย) · ตอนนี้ = กลางช่องว่างระหว่างป้ายนี้กับป้ายถัดไป
          box  = กล่อง merge ว่างที่ใบตีไว้ให้ (FCT Software version) — เขียนกลางกล่อง
          g0..g1 / gw / mid = ช่องว่างหลังข้อความป้าย (ประเมินจากความยาวป้าย × ความกว้างคอลัมน์) ถึงก่อนป้ายถัดไป"""
        raw = str(self.sh.cell_value(r, c))
        L = {"r": r, "c": c, "end": self.end(r, c), "text": raw, "s": self.si}
        box = next(((c0, c1) for (r0, c0), (r1, c1) in sorted(self.mg.items(), key=lambda x: x[0][1])
                    if r0 == r and L["end"] < c0 < nxt and not self.t(r, c0)), None)
        # 1) ใบวาดเส้นใต้ไว้ให้เขียน = เขียนบนเส้นนั้นพอดี (Automation 2 · ICT ลงชื่อท้ายใบ)
        x = self.xf(r, c)
        right = bool(x and x.alignment.hor_align == 3)          # ป้ายชิดขวา = ข้อความอยู่ทางซ้ายของช่อง
        if right:
            first = L["end"] + 1
        else:
            # ข้อความป้ายไหลเลยช่องของมันไปทางขวา — นับความกว้างจนพ้นข้อความ (เส้นที่เริ่มใต้ตัวป้ายเอง ไม่นับ)
            need, acc, tc = text_w(raw.strip(), font_k(self.book, self.sh, r, c)) * 0.8, 0.0, c
            while tc < nxt and acc < need:
                acc += colw(self.sh, tc)
                tc += 1
            first = max(L["end"] + 1, tc)
        run = self.line_run(r, first, nxt - 1)
        if run:
            g = self.gap(r, run[0], run[1])
            if g and (not box or (g["g0"] <= box[0] and g["g1"] >= box[1])):
                L.update(g, line=1)
                return L
        if box:                                   # กล่องค่าที่ใบตีไว้ (FCT Software version)
            L["box"] = box[0]
            return L
        # 2) ไม่มีเส้น = ช่องว่างหลังข้อความป้ายถึงก่อนป้ายถัดไป
        if not right:
            need, acc, tc = text_w(raw.strip(), font_k(self.book, self.sh, r, c)), 0.0, c
            while tc < nxt and acc < need:
                acc += colw(self.sh, tc)
                tc += 1
            first = max(L["end"] + 1, tc)
        L.update(self.gap(r, first, nxt - 1))
        return L

    def labels_in(self, r0, r1, out, edge, dup_suffix=""):
        for r in range(r0, r1):
            found = [(c, label_key(t)) for c, t in enumerate(self.rows[r]) if t and label_key(t)]
            for i, (c, k) in enumerate(found):
                key = k if k not in out else (k + dup_suffix if dup_suffix else None)
                if not key or key in out:
                    continue
                nxt = found[i + 1][0] if i + 1 < len(found) else edge + 1
                out[key] = self.label_slot(r, c, nxt)

    def sign_of(self, r, c, edge):
        """ช่องลงชื่อ: มีกล่อง merge ว่างใต้ป้ายพอดี (Cutting: Setup By / Check By) = เขียนชื่อในกล่องนั้น ·
        ป้ายลงท้าย ":" ("Setup by :" ของ Automation 2 · Check and confirm by production :) = ช่องว่างทางขวาเหมือนป้ายหัวใบ ·
        นอกนั้น (ICT "Setup by" กล่อง 5 แถว) = ป้าย + ขึ้นบรรทัด + ชื่อ จัดกลางในกล่องเดิม"""
        raw = str(self.sh.cell_value(r, c))
        e = self.end(r, c)
        below = self.mg.get((self.endr(r, c) + 1, c))
        if below and below[1] == e and not self.t(self.endr(r, c) + 1, c):
            return {"r": self.endr(r, c) + 1, "c": c, "box": c, "s": self.si, "text": raw}
        # กล่องตีเส้นรอบ (Automation 2 "Setup by :" U9:Y10) — ป้ายอยู่แถวบน เส้นล่างของกล่องอยู่แถวถัดไป = ชื่ออยู่แถวนั้นในกล่อง
        x = self.xf(r, c)
        if x and x.border.left_line_style and x.border.top_line_style and not self.bb(r, c):
            run = self.line_run(r + 1, c, min(edge, c + 30))
            if run and run[0] == c and not any(self.t(r + 1, cc) for cc in range(run[0], run[1] + 1)):
                L = {"r": r + 1, "c": c, "s": self.si, "text": raw, "line": 1}
                L.update(self.gap(r + 1, run[0], run[1]))
                if "g0" in L:
                    return L
        if raw.strip().endswith(":"):
            nxt = next((cc for cc in range(e + 1, edge + 1) if self.t(r, cc)), edge + 1)
            L = self.label_slot(r, c, nxt)
            return L
        return {"r": r, "c": c, "s": self.si, "text": raw, "stack": 1}

    def slots_below(self, hr, c0, c1, stop_rows=14):
        """แถวว่างใต้หัวข้อ "ปัญหาที่พบ / วิธีแก้" ไว้เขียนทีละบรรทัด
        ใบ Function checker ตีกล่อง merge ทีละบรรทัดไว้ = ใช้เฉพาะแถวที่มีกล่อง
        ใบอื่นไม่มีกล่อง = แถวว่างในช่วงคอลัมน์นั้น หยุดเมื่อเจอข้อความในแถวตั้งแต่คอลัมน์นี้ไปทางขวา (ช่องลงชื่อท้ายใบ)"""
        out = []
        hr = self.endr(hr, c0)
        boxed = (hr + 1, c0) in self.mg
        for r in range(hr + 1, min(self.sh.nrows, hr + 1 + stop_rows)):
            if boxed:
                if (r, c0) not in self.mg or self.t(r, c0):
                    break
            elif any(self.t(r, c) for c in range(c0, len(self.rows[r]))):
                break
            out.append(r)
        return {"c": c0, "end": c1, "rows": out, "s": self.si}


def head_cols(G, t1):
    """คอลัมน์ มาตรฐาน / วิธีตรวจ / ก่อนใช้ / หลังใช้ — ใบใช้ทั้งหัวไทย ("ตรวจสอบก่อนการใช้งาน") และอังกฤษ ("Before use")
    ใบ Cutting หัวไทยแยก 2 แถว ("ตรวจสอบ" / "ก่อนการใช้งาน") จึงอ่านแถวหัว 3 แถวรวมกัน"""
    cols = {}
    for r in range(max(0, t1 - 1), min(G.sh.nrows, t1 + 2)):
        for c, t in enumerate(G.rows[r]):
            low = t.lower()
            if (t.startswith("มารตฐาน") or low.startswith("std check")) and "std" not in cols:
                cols["std"] = c
            elif (t.startswith("วิธีการตรวจ") or low.startswith("method")) and "method" not in cols:
                cols["method"] = c
            elif (t.startswith("ตรวจสอบก่อน") or low.startswith("before use") or t.startswith("ก่อนการใช้")) and "bef" not in cols:
                cols["bef"] = c
            elif (t.startswith("ตรวจสอบหลัง") or low.startswith("after use") or t.startswith("หลังการใช้")) and "aft" not in cols:
                cols["aft"] = c
    return cols


def one(book, sh, si):
    G = Grid(book, sh, si)
    rows, merged = G.rows, sh.merged_cells
    f = {"title": "", "formatNo": "", "project": "", "prodFields": [], "engFields": [], "fieldLabels": {},
         "items": [], "setup": [], "ngSteps": 0, "notes": []}
    f["title"] = next((t for t in rows[0] if t), "")
    head_rows = [r for r in range(sh.nrows) if any(t in ("ลำดับ", "Noลำดับ") for t in rows[r][:3])]
    t1 = head_rows[0]
    # ใบตารางเดียว (UNLOAD / MILLING) = ไม่มีตาราง Set up check: ข้อไล่ถึงท้ายใบ · หมายเหตุ/เลขฟอร์มหาตั้งแต่หัวตาราง
    t2 = head_rows[-1] if len(head_rows) > 1 else sh.nrows
    tail = t2 if len(head_rows) > 1 else t1
    hc = head_cols(G, t1)
    std_col, bef_col, aft_col = hc["std"], hc["bef"], hc.get("aft")
    hend = lambda c: max(G.end(rr, c) for rr in range(max(0, t1 - 1), min(sh.nrows, t1 + 2)))   # ปลายกล่องหัวคอลัมน์
    bef_end, std_end = hend(bef_col), hend(std_col)
    aft_end = hend(aft_col) if aft_col is not None else None
    meth_col = hc.get("method")
    # ---- หัวใบ: ส่วน FOR PRODUCTION / FOR ENGINEER ----
    part = None
    for r in range(t1):
        line = rows[r]
        if any(t == "FOR PRODUCTION" for t in line): part = "prodFields"; continue
        if any(t == "FOR ENGINEER" for t in line): part = "engFields"; continue
        if not part: continue
        for t in line:
            k = label_key(t) if t else None
            if k and k not in f[part]:
                f[part].append(k)
                f["fieldLabels"][k] = t.rstrip(" :").strip()
    # ---- ตารางที่ 1: ตรวจก่อน/หลังใช้งาน ----
    cells_items = {}
    ref = []
    r = t1 + 1
    while r < t2:
        no = rows[r][1]
        if not re.match(r"^\d+$", no):
            r += 1
            continue
        span_end = G.endr(r, 1)                    # เลขข้อ merge หลายแถว (Cutting ข้อ 1 / ข้อ 8 · Commu ข้อ Counter)
        name = next((rows[rr][2] for rr in range(r, span_end + 1) if rows[rr][2]), "")
        if not name:
            r = span_end + 1
            continue
        # Slot ในช่องก่อนใช้งาน (Commu Counter: Slot0..3 · Cutting ข้อ 8: หัว 0/1/2) = ช่องตัวเลขหลายช่อง ค่าอยู่แถวถัดไป
        heads = [(c, rows[r][c]) for c in range(bef_col, bef_end + 1) if rows[r][c] and not UNIT_RE.match(rows[r][c])]
        unit = next(((c, rows[rr][c]) for rr in range(r, span_end + 1) for c in range(bef_col, bef_end + 1)
                     if rows[rr][c] and UNIT_RE.match(rows[rr][c])), None)
        std_rows = [rr for rr in range(r, span_end + 1) if merged_text(sh, merged, rr, std_col)]
        meth = " / ".join(t for t in (merged_text(sh, merged, rr, meth_col) for rr in range(r, span_end + 1)) if t) if meth_col else ""
        base = {"no": no, "name": name}
        if heads and span_end > r:
            # ช่องหลายค่า — std ของแต่ละหัวอยู่แถวค่าฝั่งมาตรฐาน (Cutting: 10 / 10 / 10)
            vr = r + 1
            stdh = [(c, rows[r][c]) for c in range(std_col, std_end + 1) if rows[r][c]]
            stdv = [rows[vr][c] for c, _ in stdh]
            nm_ = lambda h: ("หัว " + h) if re.match(r"^\d+$", h) else h
            std = " · ".join(f"{nm_(h)}: {v}" for (_, h), v in zip(stdh, stdv) if v) if stdh else merged_text(sh, merged, vr, std_col)
            lab = [nm_(h) for _, h in heads]
            it = dict(base, std=std, num=True, slots=lab, noAfter=True)
            if meth: it["method"] = meth
            f["items"].append(it)
            cells_items[no] = {"r": vr, "slots": [[vr, c] for c, _ in heads]}
            r = span_end + 1
            continue
        if len(std_rows) > 1 and not heads and all((rr, bef_col) not in G.cover or G.cover[(rr, bef_col)][0] == rr for rr in std_rows):
            # ข้อเดียวมีเกณฑ์หลายแถว แต่ละแถวมีช่องผลของตัวเอง (Cutting ข้อ 1: ไม่แตก ไม่บิ่น / ไม่เป็น Bari)
            for k, rr in enumerate(std_rows):
                key = no if k == 0 else f"{no}-{k + 1}"
                it = dict(base, no=key, disp=no, std=merged_text(sh, merged, rr, std_col))
                m = merged_text(sh, merged, rr, meth_col) if meth_col else ""
                if m: it["method"] = m
                if aft_col is not None and grey(book, sh, rr, aft_col): it["noAfter"] = True
                f["items"].append(it)
                cells_items[key] = rr
            r = span_end + 1
            continue
        std = " ".join(merged_text(sh, merged, rr, std_col) for rr in std_rows)
        # เกณฑ์ของใบเขียน "อ้างอิงจากเอกสารการ / Maintenance / ICT , Function / หมายเลขเอกสาร / FW-ZZ-220"
        # แยกทีละช่องทีละแถว (ไม่ได้รวมช่อง) — เป็นเกณฑ์กลางของทั้งตาราง ไม่ใช่ของข้อที่อยู่แถวนั้น
        # ข้อที่มีเกณฑ์ของตัวเองขึ้นต้นด้วย "ต้อง…" (ต้องไม่ชำรุดหรือขาด · ต้องเป็น 0) · ใบที่มีคอลัมน์วิธีตรวจ (Cutting) ทุกข้อมีเกณฑ์ของตัวเอง
        own = std if (std.startswith("ต้อง") or meth_col is not None) else ""
        if std and not own and not std.startswith("หมายเหตุ"):
            ref.append(std)
        it = dict(base, std=own)
        if meth: it["method"] = meth
        # Counter = ลงเป็นตัวเลข (หมายเหตุ * ของใบ) — ใบสะกด "Couter" · "เคลียร์ Couter pass rate ต้องเป็น 0" เป็นข้อเช็คปกติ
        if re.search(r"cou?n?ter$", name, re.I):
            it["num"] = True
        cell = r
        if unit:
            # ช่องก่อนใช้งานมีหน่วยพิมพ์ไว้ (Cutting ข้อ 7 ".mm") = ลงตัวเลข · เขียนค่ากลางช่วงก่อนหน่วย
            it["num"] = True
            it["unit"] = unit[1].strip(" .")
            cell = {"r": r, "c": G.mid(bef_col, unit[0] - 1)}
        if aft_col is not None and grey(book, sh, r, aft_col):
            it["noAfter"] = True
        f["items"].append(it)
        cells_items[no] = cell
        r = span_end + 1
    f["refStd"] = " ".join(ref)
    # ---- ตารางที่ 2: Set up check ----
    step_rows = 0
    setup_rows = {}
    steps = []
    for r in range(t2 + 1, sh.nrows):
        line = rows[r]
        name = line[2]
        if re.search(r"Step master NG", name, re.I):
            continue
        # ช่องบันทึก Step master NG (ICT): เลข 1..20 เรียงสองคอลัมน์
        if not line[1] and re.match(r"^\d+$", name):
            step_rows += 1
            for c, t in enumerate(line):
                if re.match(r"^\d+$", t):
                    steps.append((int(t), r, c + 1))
            continue
        if not re.match(r"^\d+$", line[1]) or not name:
            if line[1] in ("บันทึก", "สัญลักษณ์ในการตัดสินใจ") or "สัญลักษณ์" in " ".join(line):
                break
            continue
        low = name.lower()
        kind = ("masterOk" if "master ok" in low else "masterNg" if "master ng" in low
                else "pieces" if "ชิ้นงาน" in name else "log" if "log data" in low else "check")
        f["setup"].append({"no": line[1], "name": name, "std": merged_text(sh, merged, r, std_col), "kind": kind})
        sg = G.gap(r, bef_col, bef_end)
        setup_rows[line[1]] = {"r": r, "bs": [sg["g0"], sg["g1"]]} if sg else r
    f["ngSteps"] = step_rows * 2
    # ---- หมายเหตุท้ายตาราง + เลขฟอร์ม ----
    for r in range(tail, sh.nrows):
        for c, t in enumerate(rows[r]):
            if c >= 8 and t.strip("* ") and t.startswith(("*", "Master", "Result", "กรณี", "ต้องจัดทำ", "โดยเด็ดขาด", "ห้าม", "หัวข้อที่")):
                f["notes"].append(t if not t.startswith("หัวข้อที่") else "** " + t)
            if t.startswith("Format"):
                f["formatNo"] = t
        if rows[r][1].startswith("**"):
            f["project"] = rows[r][1].lstrip("* ").strip()
    edge = G.edge()
    # ช่วงกล่องของคอลัมน์ก่อน/หลังใช้ต่อแถว — Export รวมเป็นกล่องเดียวจัดกลาง (ช่องเดียวในคอลัมน์แคบ = ShrinkToFit ตัวจิ๋ว)
    for no, x in list(cells_items.items()):
        if isinstance(x, dict) and x.get("slots"):
            continue
        r_ = x if isinstance(x, int) else x["r"]
        unit_c = None
        if isinstance(x, dict) and "c" in x:
            unit_c = next((c for c in range(bef_col, bef_end + 1) if UNIT_RE.match(rows[r_][c] or "")), None)
        bg = G.gap(r_, bef_col, (unit_c - 1) if unit_c else bef_end)
        sp = {"r": r_}
        if isinstance(x, dict):
            sp.update(x)
        if bg:
            sp["bs"] = [bg["g0"], bg["g1"]]
        if aft_col is not None:
            ag = G.gap(r_, aft_col, aft_end)
            if ag:
                sp["as"] = [ag["g0"], ag["g1"]]
        cells_items[no] = sp
    C = {"labels": {}, "items": cells_items, "setupRows": setup_rows,
         "ng": [[r, c] for (_, r, c) in sorted(steps)],
         "bef": G.mid(bef_col, bef_end), "aft": G.mid(aft_col, aft_end) if aft_col is not None else None}
    G.labels_in(0, t1, C["labels"], edge)
    # ใบที่ From / To Model อยู่คนละแถว และมี "PCB Name" ทั้งสองแถว (FCT all project · 17 พ.ย. 2026)
    # แถว From = PCB ของรุ่นเดิม (fromPcbName) · แถว To = PCB ของรุ่นใหม่ (pcbName ที่ Production กรอก) — ใบอื่นไม่เข้าเงื่อนไข ไม่เปลี่ยน
    Lb = C["labels"]
    if all(k in Lb for k in ("fromModel", "toModel", "pcbName")) and Lb["pcbName"]["r"] == Lb["fromModel"]["r"] != Lb["toModel"]["r"]:
        rt = Lb["toModel"]["r"]
        found = [(c, label_key(t)) for c, t in enumerate(rows[rt]) if t and label_key(t)]
        for i, (c, k) in enumerate(found):
            if k == "pcbName":
                nxt = found[i + 1][0] if i + 1 < len(found) else edge + 1
                Lb["fromPcbName"] = Lb["pcbName"]
                Lb["pcbName"] = G.label_slot(rt, c, nxt)
                break
    for r in range(sh.nrows):
        for c, t in enumerate(rows[r]):
            low = t.lower()
            if t == "ปัญหาที่พบ" and "prob" not in C:
                C["prob"] = G.slots_below(r, c, G.end(r, c))
            elif re.match(r"^วิธี(การ)?แก้", t) and "fix" not in C:
                C["fix"] = G.slots_below(r, c, G.end(r, c))
            elif re.match(r"^setup by\s*:?$", low) and "setupBy" not in C:
                C["setupBy"] = G.sign_of(r, c, edge)
            elif re.match(r"^check by\s*:?$", low) and "checkBy" not in C:
                C["checkBy"] = G.sign_of(r, c, edge)
            elif "check and confirm" in low and "confirm" not in C:
                C["confirm"] = G.sign_of(r, c, edge)
            elif low.startswith("approved by") and "approve" not in C:
                C["approve"] = G.sign_of(r, c, edge)
    f["cells"] = C
    # ไม่มีคอลัมน์ "ตรวจสอบหลังการใช้งาน" (ใบ SIS แท็บ "ใช้ปัจจุบัน" · 19 พ.ย. 2026) = ตรวจก่อนใช้อย่างเดียว เหมือน AUTO2
    # → จบการผลิตแล้วจบใบเลย ไม่ค้างรอเช็คหลังใช้ (setup_req.js endProd) · ฟอร์มเดิมทุกใบมีคอลัมน์นี้ ไม่โดน
    if aft_col is None:
        f["noAfterPhase"] = True
    return f


def auto2(book):
    """ใบ MACHINE AUTOMATION SETUP REQUISITION (F-EN-109) — ทั้งไลน์ AUTOMATION 2 ใบเดียว 3 แท็บ (30 ต.ค. 2026)
    หน้างาน: "Setup ของ Automation 2 เช็ค 1 อันไปเครื่องต่อไปเลย ให้สแกนเครื่องไหนก็ได้ … เอาฟอร์มตามที่ให้ไปเป๊ะๆ"
    - ข้อแบ่งเป็นหมวดตามสถานี (1.0 Load Carrier … 10.0 Unload) · ข้อย่อยเลขเขียนในชื่อ (" 1.1 ตรวจสอบ Gripper")
      ใบมีเลขซ้ำ (Heat staking 5.3 สองข้อ) → คีย์ข้อซ้ำต่อท้าย "-2" แต่โชว์เลขตามใบ (disp)
    - ตรวจก่อนใช้งานอย่างเดียว (ไม่มีคอลัมน์หลังใช้งาน) → noAfterPhase
    - ข้อ "ต้องอยู่ใน Spec 0.4 - 0.6 Mpa" = ลงค่า (min/max/unit) ไม่ต้องถ่ายรูป — หน้างาน: "ให้กรอกค่าอย่างเดียวไม่ต้องถ่ายรูป"
    - 9.7 Master Leakage Test OK/NG = 2 ช่อง (OK / NG) แบบ Master ของใบอื่น
    - Set Up Check (แท็บ 3): ชิ้นงาน > 3 แผ่น · Log Data · เปิด MES ทุก Station"""
    f = {"title": "", "formatNo": "", "project": "", "prodFields": [], "engFields": [], "fieldLabels": {},
         "items": [], "setup": [], "ngSteps": 0, "notes": [], "sections": [], "noAfterPhase": True, "refStd": ""}
    sheets = [Grid(book, book.sheet_by_index(i), i) for i in range(book.nsheets)]
    G0 = sheets[0]
    f["title"] = next((t for t in G0.rows[0] if t), "")
    C = {"labels": {}, "items": {}, "setupRows": {}, "ng": [], "bef": None, "aft": None}
    seen = {}
    sec = None
    for G in sheets:
        hdr = next((r for r in range(G.sh.nrows) if G.rows[r][1] == "ลำดับ"), None)
        if hdr is None:
            continue
        hc = head_cols(G, hdr)
        is_setup = any(t.lower().startswith("set up check") for t in G.rows[hdr])
        bcol = hc.get("bef") if not is_setup else next(c for c, t in enumerate(G.rows[hdr]) if t.lower().startswith("set up check"))
        bend = G.end(hdr, bcol)
        bmid = G.mid(bcol, bend)
        bspan = lambda rr: (lambda g: {"bs": [g["g0"], g["g1"]]} if g else {})(G.gap(rr, bcol, bend))
        if G is G0:
            part = None
            for r in range(hdr):
                line = G.rows[r]
                if "FOR PRODUCTION" in line: part = "prodFields"; continue
                if "FOR ENGINEER" in line: part = "engFields"; continue
                if not part: continue
                for t in line:
                    k = label_key(t) if t else None
                    if k and k not in f[part]:
                        f[part].append(k)
                        f["fieldLabels"][k] = t.rstrip(" :").strip()
            G.labels_in(0, hdr, C["labels"], G.edge(), dup_suffix="2")      # "Model name" ส่วน ENGINEER = toModel2
        r = hdr + 1
        while r < G.sh.nrows:
            line = G.rows[r]
            no, name = line[1], line[2]
            if is_setup:
                if re.match(r"^\d+$", no) and name:
                    low = name.lower()
                    kind = "pieces" if "ชิ้นงาน" in name else "log" if "log data" in low else "check"
                    f["setup"].append({"no": no, "name": name, "std": merged_text(G.sh, G.sh.merged_cells, r, hc["std"]), "kind": kind})
                    C["setupRows"][no] = {"s": G.si, "r": r, "c": bmid, **bspan(r)}
                r += 1
                continue
            if re.match(r"^\d+$", no) and name:                       # หัวหมวด "1.0 Load Carrier"
                sec = {"no": no, "name": name}
                f["sections"].append(sec)
                r += 1
                continue
            m = re.match(r"^(\d+\.\d+)\s+(.*)$", name)
            if not m or not sec:
                r += 1
                continue
            disp, nm = m.group(1), m.group(2).strip()
            key = disp if disp not in seen else f"{disp}-{seen[disp] + 1}"
            seen[disp] = seen.get(disp, 0) + 1
            std = merged_text(G.sh, G.sh.merged_cells, r, hc["std"])
            it = {"no": key, "disp": disp, "name": nm, "std": std, "sec": sec["no"], "noAfter": True}
            sp = re.search(r"spec\s*([\d.]+)\s*-\s*([\d.]+)\s*([A-Za-z%]+)?", std, re.I)
            if sp:
                it.update(num=True, min=float(sp.group(1)), max=float(sp.group(2)), unit=(sp.group(3) or ""))
            span = G.endr(r, 2)
            heads = [(c, G.rows[r][c]) for c in range(bcol, G.end(hdr, bcol) + 1) if G.rows[r][c] in ("OK", "NG")]
            if heads and span > r:
                # Master OK / NG ของเครื่อง Leakage — ช่องผลอยู่แถวล่างใต้ป้าย OK / NG
                it.update(kind="master", slots=["Master " + h for _, h in heads], expect=[h for _, h in heads])
                C["items"][key] = {"s": G.si, "r": span, "slots": [[span, G.mid(c, G.end(r, c))] for c, _ in heads]}
            else:
                C["items"][key] = {"s": G.si, "r": r, "c": bmid, **bspan(r)}
            f["items"].append(it)
            r = span + 1
    # ท้ายใบ (แท็บสุดท้าย): ลงชื่อ · ปัญหา/วิธีแก้ · เลขฟอร์ม
    for G in sheets:
        edge = G.edge()
        for r, line in enumerate(G.rows):
            for c, t in enumerate(line):
                low = t.lower()
                if t.startswith("Format") and not f["formatNo"]:
                    f["formatNo"] = t
                if t.startswith("**") and not f["project"]:
                    f["project"] = t.lstrip("* ").strip()
                if t == "ปัญหาที่พบ" and "prob" not in C:
                    C["prob"] = G.slots_below(r, c, G.end(r, c), 23)
                elif re.match(r"^วิธี(การ)?แก้", t) and "fix" not in C:
                    C["fix"] = G.slots_below(r, c, G.end(r, c), 23)
                elif re.match(r"^setup by\s*:?$", low) and "setupBy" not in C:
                    C["setupBy"] = G.sign_of(r, c, edge)
                elif "check and confirm" in low and "confirm" not in C:
                    C["confirm"] = G.sign_of(r, c, edge)
                elif low.startswith("approved by") and "approve" not in C:
                    C["approve"] = G.sign_of(r, c, edge)
    f["cells"] = C
    f["sheets"] = list(range(book.nsheets))
    return f


def rel(p):
    return os.path.relpath(p, ROOT).replace("\\", "/")


def main():
    src = src_file()
    book = xlrd.open_workbook(src, formatting_info=True)
    forms = {}
    for sname, code in SHEETS.items():
        # sheetIndex = ลำดับแท็บในไฟล์ (0-based) — Export เก็บไว้แท็บเดียว ลบแท็บอื่นทิ้งในไฟล์ที่ส่งออก
        si = book.sheet_names().index(sname)
        forms[code] = dict(sheet=sname, sheetIndex=si, **one(book, book.sheet_by_name(sname), si))
    for fname, sname, code in EXTRA:
        p = find_file(lambda f, n=fname: f == n)
        if not p:
            print("ข้าม", code, "— ไม่เจอไฟล์", fname)
            continue
        bk = xlrd.open_workbook(p, formatting_info=True)
        si = bk.sheet_names().index(sname)
        forms[code] = dict(sheet=sname, sheetIndex=si, source=rel(p), **one(bk, bk.sheet_by_name(sname), si))
    p = find_file(lambda f: f == AUTO2_FILE)
    if p:
        bk = xlrd.open_workbook(p, formatting_info=True)
        forms["AUTO2"] = dict(sheet="*", sheetIndex=0, source=rel(p), **auto2(bk))
    else:
        print("ข้าม AUTO2 — ไม่เจอไฟล์", AUTO2_FILE)
    fa = sorted(f for f in (os.listdir(FCTALL_DIR) if os.path.isdir(FCTALL_DIR) else [])
                if f.lower().endswith(".xls") and f.lower().startswith("fct all project"))
    if fa:
        p = os.path.join(FCTALL_DIR, fa[-1])
        bk = xlrd.open_workbook(p, formatting_info=True)
        forms["FCTALL"] = dict(sheet=bk.sheet_names()[0], sheetIndex=0, source=rel(p), **one(bk, bk.sheet_by_index(0), 0))
    else:
        print("ข้าม FCTALL — ไม่เจอไฟล์ FCT all project*.xls ใน", rel(FCTALL_DIR))
    fs_ = sorted(f for f in (os.listdir(SIS_DIR) if os.path.isdir(SIS_DIR) else [])
                 if f.lower().endswith(".xls") and "setup requisition for sis" in f.lower())
    if fs_:
        p = os.path.join(SIS_DIR, fs_[-1])
        bk = xlrd.open_workbook(p, formatting_info=True)
        if SIS_SHEET_NAME in bk.sheet_names():
            si = bk.sheet_names().index(SIS_SHEET_NAME)
            forms["SIS5G"] = dict(sheet=SIS_SHEET_NAME, sheetIndex=si, source=rel(p), **one(bk, bk.sheet_by_index(si), si))
        else:
            print("ข้าม SIS5G — ไม่เจอแท็บ", SIS_SHEET_NAME, "ใน", rel(p), "(มี:", ", ".join(bk.sheet_names()) + ")")
    else:
        print("ข้าม SIS5G — ไม่เจอไฟล์ *Setup requisition for SIS*.xls ใน", rel(SIS_DIR))
    out = {
        "_note": "สร้างโดย zones/AUTOMATION/extract_setup.py — ห้ามแก้มือ ให้แก้ใบต้นฉบับแล้วรันซ้ำ",
        "source": rel(src),
        "extractedAt": datetime.datetime.now().isoformat(timespec="seconds"),
        "forms": forms,
    }
    # ฟอร์มเดิมที่ข้อไม่ตรงกับชุดใหม่ = เก็บไว้ให้ใบขอเก่าใช้ต่อ (setup_req.js เลือกตามวันที่สร้างใบ)
    if os.path.exists(OUT):
        try:
            with open(OUT, encoding="utf-8") as fh:
                old = json.load(fh)
            sig = lambda F: {k: [(i["no"], i["name"]) for i in v.get("items", [])] + [v.get("source", "")] for k, v in F.items()}
            so, sn = sig(old.get("forms", {})), sig(forms)
            # เพิ่มฟอร์มใหม่อย่างเดียว (ของเดิมตรงทุกฟอร์ม) = ไม่ใช่รุ่นใหม่ — คงรุ่นเดิมไว้ ใบที่ค้างอยู่จะได้ไม่ต้องไปใช้ฟอร์มสำเนา
            if all(sn.get(k) == v for k, v in so.items()) and old.get("extractedAt"):
                out["extractedAt"] = old["extractedAt"]
            elif so != sn:
                os.makedirs(PREV_DIR, exist_ok=True)
                dst = os.path.join(PREV_DIR, re.sub(r"[^0-9T]", "", old.get("extractedAt", "old")) + ".json")
                if not os.path.exists(dst):
                    shutil.copyfile(OUT, dst)
                    print("เก็บฟอร์มรุ่นก่อนไว้ที่", rel(dst))
        except Exception as e:
            print("เก็บฟอร์มรุ่นก่อนไม่ได้:", e)
    with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    for code, f in forms.items():
        print(f"{code:7} {len(f['items']):2} ข้อ · setup {len(f['setup'])} · NG steps {f['ngSteps']:2} · "
              f"prod {f['prodFields']} · eng {f['engFields']}")
    print("->", OUT)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
