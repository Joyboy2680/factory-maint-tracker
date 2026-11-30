# เครื่องจักร + ตัวละคร pixel ของหน้า /monitor (ธีมดำ) — วาดด้วยโค้ดทั้งหมด ดู docs/monitor.md
# 1 จุดในภาพ = 2 หน่วยผัง · เครื่อง = แถบ 4 เฟรม เล่นตอนเครื่องเดิน · ตัวละคร = ตาราง 5 คอลัมน์ (ยืน + เดิน 4) x 3 แถว (หน้า ข้าง หลัง)
# ใช้: python monitor_art.py public/monitor_img/v3
# ธีมตามช่วงเวลา (4 พ.ย. 2026): python monitor_art.py public/monitor_img/v3/space --theme=space · forest · ocean — ชื่อไฟล์และขนาดเท่าชุดปกติ หน้าเว็บสลับโฟลเดอร์อย่างเดียว
import sys, os, math
from PIL import Image, ImageDraw

THEME = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--theme=")), "normal")
sys.argv = [a for a in sys.argv if not a.startswith("--theme=")]
OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
SCALE = 2
F = 4

OL = (40, 50, 66); W1 = (252, 253, 254); W2 = (236, 240, 245); W3 = (214, 220, 230); W4 = (178, 188, 203)
DK = (8, 12, 19); DK2 = (54, 68, 88); DK3 = (82, 98, 120); GL = (5, 10, 20)
CH_TOP = (62, 72, 89); CH_FRONT = (37, 44, 56); CH_LOW = (27, 33, 43); CH_LOWER = (18, 23, 31); RIM = (108, 124, 148); VENT = (70, 82, 102)
CY = (56, 189, 248); CY2 = (14, 165, 233); GR = (34, 197, 94); GR2 = (21, 128, 61); AM = (245, 158, 11); AM2 = (253, 224, 71)
RD = (239, 68, 68); VI = (139, 92, 246); VI2 = (196, 181, 253); BL = (37, 99, 235); TE = (13, 148, 136); OR = (234, 88, 12)
ST = (148, 163, 184); ST2 = (100, 116, 139); ST3 = (203, 213, 225); GOLD = (250, 204, 21); PCB = (22, 120, 74); PCB2 = (34, 160, 96)

# สีตัวเครื่องตามธีม · ⚠ ไม่แตะสีสถานะ (GR RD AM) และสีไลน์ คนอ่านจำสีพวกนั้นอยู่
# ห้อง Base: พื้น 2 สี · ผนัง · หน้าต่าง · พรม 2 สี
ROOM = {"floor": (17, 22, 30), "tile": (24, 30, 40), "wall": (34, 41, 53), "win": (15, 26, 54), "rug": (17, 37, 66), "rug2": (37, 99, 235)}
if THEME == "space":     # ยานอวกาศ: ตัวถังเงิน ขอบสว่าง จอม่วง
    CH_TOP, CH_FRONT, CH_LOW, CH_LOWER, RIM, VENT = (150, 160, 190), (88, 96, 128), (62, 68, 98), (40, 44, 68), (196, 206, 234), (122, 132, 172)
    CY, CY2 = (167, 139, 250), (139, 92, 246)
    ROOM = {"floor": (20, 18, 44), "tile": (30, 27, 62), "wall": (52, 50, 92), "win": (6, 4, 24), "rug": (40, 30, 92), "rug2": (167, 139, 250)}
elif THEME == "forest":  # กระท่อมไม้: ตัวถังไม้ ขอบไม้อ่อน จอเขียวใบไม้
    CH_TOP, CH_FRONT, CH_LOW, CH_LOWER, RIM, VENT = (122, 86, 52), (78, 54, 34), (58, 40, 26), (38, 26, 18), (160, 120, 76), (50, 96, 54)
    CY, CY2 = (132, 204, 22), (101, 163, 13)
    ROOM = {"floor": (48, 34, 22), "tile": (62, 44, 28), "wall": (78, 56, 36), "win": (14, 44, 28), "rug": (28, 62, 36), "rug2": (132, 204, 22)}
elif THEME == "ocean":   # เรือดำน้ำ: ตัวถังเขียวน้ำทะเล ขอบทองเหลือง จอฟ้าน้ำทะเล
    CH_TOP, CH_FRONT, CH_LOW, CH_LOWER, RIM, VENT = (40, 98, 122), (22, 62, 84), (16, 46, 64), (10, 30, 44), (214, 170, 86), (34, 120, 142)
    CY, CY2 = (34, 211, 238), (6, 182, 212)
    ROOM = {"floor": (10, 34, 50), "tile": (14, 44, 64), "wall": (22, 62, 84), "win": (4, 40, 70), "rug": (12, 60, 88), "rug2": (34, 211, 238)}


class C:
    def __init__(s, w, h):
        s.w, s.h = w, h
        s.im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        s.d = ImageDraw.Draw(s.im)

    def r(s, x, y, w, h, c):
        if w <= 0 or h <= 0:
            return
        if len(c) == 4 and c[3] < 255:
            for j in range(y, y + h):
                for i in range(x, x + w):
                    s.p(i, j, c)
            return
        s.d.rectangle([x, y, x + w - 1, y + h - 1], fill=c)

    def p(s, x, y, c):
        if not (0 <= x < s.w and 0 <= y < s.h):
            return
        if len(c) == 4 and c[3] < 255:
            if not c[3]:
                return
            b = s.im.getpixel((x, y))
            a = c[3] / 255
            if b[3] == 0:
                s.im.putpixel((x, y), c)
            else:
                s.im.putpixel((x, y), tuple(round(b[k] * (1 - a) + c[k] * a) for k in range(3)) + (255,))
            return
        s.d.point((x, y), fill=c)

    def o(s, x, y, w, h, c, ol=OL):
        s.r(x, y, w, h, ol)
        s.r(x + 1, y + 1, w - 2, h - 2, c)

    def line(s, a, b, c, d, col):
        s.d.line([a, b, c, d], fill=col)


def theme_deco(c, x, y, w, h, full=True):
    """ลายตกแต่งตามธีมบนขอบเครื่อง · ธีมปกติไม่วาดอะไร"""
    if THEME == "space":        # หมุดตัวถัง + ไฟสัญญาณปลายเครื่อง
        for i in range(x + 6, x + w - 5, 8):
            c.p(i, y + 3, W1); c.p(i, y + h - 4, RIM)
        c.r(x + w - 6, y + 2, 2, 2, VI2)
    elif THEME == "forest":     # มอสเกาะขอบบน เถาวัลย์ไหลลงข้างเครื่อง เห็ดที่เท้า
        moss, moss2 = (74, 124, 44), (116, 168, 60)
        for i in range(x + 1, x + w - 1):
            k = (i * 7) % 11
            c.r(i, y, 1, 1 + (k % 3), moss if k % 4 else moss2)
        for vx, n in ((x + 1, h // 2), (x + w - 2, h // 3)):
            for j in range(y + 2, y + 2 + n):
                c.p(vx + (1 if j % 6 == 0 else 0), j, moss if j % 5 else moss2)
        if full:
            c.r(x + w - 15, y + h - 7, 5, 2, (200, 60, 50)); c.p(x + w - 14, y + h - 7, W1); c.r(x + w - 13, y + h - 5, 1, 2, W2)
    elif THEME == "ocean":      # หมุดทองเหลือง · หอยเกาะขอบล่าง · สาหร่ายที่เท้า
        for i in range(x + 4, x + w - 3, 9):
            c.p(i, y + 2, GOLD); c.p(i, y + h - 4, GOLD)
        for i in range(x + 7, x + w - 5, 17):
            c.r(i, y + h - 6, 2, 1, (226, 232, 240)); c.p(i, y + h - 7, (148, 163, 184))
        if full:
            for j in range(0, 8):
                c.p(x + 2 + (j % 2), y + h - 4 - j, (20, 150, 110))


def chassis(c, x, y, w, h, accent, top=7):
    """ตัวเครื่อง: เงา · ขา · หน้าเครื่องกราไฟต์ · ฝาบน · แถบสีประจำไลน์เรืองแสง"""
    c.r(x + 2, y + h - 1, w - 2, 3, (0, 0, 0, 110))
    c.r(x + 3, y + h - 2, 5, 2, CH_LOWER)
    c.r(x + w - 8, y + h - 2, 5, 2, CH_LOWER)
    c.o(x, y, w, h - 2, CH_FRONT, RIM)
    c.r(x + 1, y + 1, w - 2, top, CH_TOP)
    c.r(x + 1, y + top + 1, w - 2, 1, CH_LOW)
    c.r(x + 1, y + top + 2, w - 2, 2, accent)
    c.r(x + 1, y + h - 5, w - 2, 2, CH_LOW)
    c.r(x + 1, y + h - 3, w - 2, 1, CH_LOWER)
    for px, py in ((x + 2, y + 2), (x + w - 3, y + 2)):
        c.p(px, py, RIM)
    theme_deco(c, x, y, w, h)


def window(c, x, y, w, h):
    c.o(x, y, w, h, DK)
    c.r(x + 1, y + 1, w - 2, 1, GL)
    c.r(x + 1, y + h - 2, w - 2, 1, DK2)


def glass(c, x, y, w, h):
    # แสงสะท้อนกระจกเฉียง ๆ
    for i in range(0, min(w, h) - 2):
        c.p(x + w - 5 - i, y + 1 + i, (255, 255, 255, 26))
        c.p(x + w - 6 - i, y + 1 + i, (255, 255, 255, 26))
        c.p(x + w - 9 - i, y + 1 + i, (255, 255, 255, 14))


def screen(c, x, y, w, h, f, kind="bars", col=CY):
    c.o(x, y, w, h, GL, DK2)
    ix, iy, iw, ih = x + 1, y + 1, w - 2, h - 2
    if kind == "bars":
        for i in range(0, iw - 1, 3):
            bh = 1 + ((i * 7 + f * 5) % max(2, ih - 1))
            c.r(ix + i, iy + ih - bh, 2, bh, col)
    elif kind == "wave":
        for i in range(iw):
            yy = iy + ih // 2 + round(math.sin((i + f * 3) * .7) * (ih / 2 - 1))
            c.p(ix + i, yy, col)
    elif kind == "lines":
        for j in range(0, ih, 2):
            ln = 3 + ((j * 5 + f * 3) % max(1, iw - 3))
            c.r(ix, iy + j, ln, 1, col if j % 4 else GR)
    elif kind == "ok":
        c.r(ix, iy, iw, ih, (6, 60, 40))
        c.r(ix + 1, iy + 1 + (f % 2), iw - 2, 1, GR)
        c.r(ix + 1, iy + ih - 2, iw - 2 - (f % 3), 1, GR)


def buttons(c, x, y, f):
    c.r(x, y, 3, 3, GR if f % 2 else GR2)
    c.r(x + 4, y, 3, 3, AM)
    c.r(x + 8, y, 3, 3, RD)


def vents(c, x, y, w, n=3):
    for i in range(n):
        c.r(x, y + i * 2, w, 1, VENT)


def pcb(c, x, y, w, h):
    c.r(x, y, w, h, PCB)
    c.r(x, y, w, 1, PCB2)
    for i in range(1, w - 1, 3):
        c.p(x + i, y + h - 1, GOLD)
    if h > 3:
        c.r(x + w // 3, y + 1, 3, h - 2, DK)


def sheet(name, draw, w, h):
    s = Image.new("RGBA", (w * F, h), (0, 0, 0, 0))
    for f in range(F):
        c = C(w, h)
        draw(c, f)
        s.alpha_composite(c.im, (w * f, 0))
    s = s.resize((s.width * SCALE, s.height * SCALE), Image.NEAREST)
    s.save(os.path.join(OUT, name + ".png"), optimize=True)
    return s


A1, A2C, EC, CC = (59, 130, 246), (167, 139, 250), (45, 212, 191), (251, 146, 60)


# ---------- Automation 1 ----------
def ict(c, f):
    W, H = 150, 85
    chassis(c, 0, 0, W, H, A1)
    window(c, 26, 14, 76, 56)
    # แท่นทดสอบ + PCB + หัวกดเข็ม
    c.r(30, 56, 68, 10, ST2); c.r(30, 56, 68, 1, ST); c.r(34, 66, 4, 2, DK2); c.r(90, 66, 4, 2, DK2)
    pcb(c, 40, 51, 48, 5)
    c.r(32, 16, 3, 40, ST2); c.r(93, 16, 3, 40, ST2)
    off = [0, 3, 6, 3][f]
    c.r(38, 18 + off, 52, 13, ST3); c.r(38, 18 + off, 52, 1, W1); c.r(38, 30 + off, 52, 1, ST2)
    c.r(61, 16, 6, 3 + off, ST)
    for i in range(0, 46, 3):
        c.r(41 + i, 31 + off, 1, 5, GOLD)
    glass(c, 26, 14, 76, 56)
    screen(c, 108, 14, 34, 22, f, "bars")
    screen(c, 108, 39, 34, 11, f, "ok")
    buttons(c, 114, 56, f)
    vents(c, 108, 63, 34)
    c.r(7, 16, 13, 28, CH_LOW); c.r(8, 17, 11, 2, RIM); vents(c, 9, 22, 9, 5); buttons(c, 8, 50, f)


def fct(c, f):
    W, H = 150, 85
    chassis(c, 0, 0, W, H, A1)
    screen(c, 8, 13, 134, 13, f, "wave", CY)
    for b in range(3):
        x = 8 + b * 46
        window(c, x, 29, 42, 40)
        pcb(c, x + 6, 52, 30, 5)
        c.r(x + 4, 57, 34, 8, ST2); c.r(x + 4, 57, 34, 1, ST)
        act = (f + b) % 3 == 0
        c.r(x + 9, 32, 24, 11, ST3); c.r(x + 9, 32, 24, 1, W1)
        drop = 5 if act else 2
        for i in range(0, 22, 4):
            c.r(x + 11 + i, 43, 1, drop, GOLD)
        c.r(x + 3, 31, 3, 3, GR if act else GR2)
        glass(c, x, 29, 42, 40)
    buttons(c, 66, 72, f)


def flip(c, f):
    W, H = 150, 65
    chassis(c, 0, 0, W, H, A1)
    window(c, 22, 13, 84, 44)
    c.r(26, 48, 76, 6, ST2); c.r(26, 48, 76, 1, ST)
    # แกนกลับชิ้นงาน: PCB หมุนรอบแกนกลาง
    cx, cy = 64, 32
    c.r(30, cy - 2, 68, 3, ST); c.r(28, cy - 5, 5, 11, ST2); c.r(95, cy - 5, 5, 11, ST2)
    h = [10, 5, 1, 5][f]
    c.r(cx - 22, cy - h, 44, h * 2 + 1, PCB if f < 2 else PCB2)
    c.r(cx - 22, cy - h, 44, 1, PCB2)
    for i in range(0, 42, 4):
        c.p(cx - 21 + i, cy + h, GOLD)
    glass(c, 22, 13, 84, 44)
    c.r(6, 15, 11, 26, CH_LOW); vents(c, 8, 19, 7, 4); buttons(c, 5, 46, f)
    screen(c, 112, 14, 30, 18, f, "lines")
    buttons(c, 118, 38, f); vents(c, 112, 46, 30)


def conveyor(c, f):
    W, H = 150, 50
    c.r(2, H - 3, W - 2, 3, (15, 23, 42, 45))
    # ขา + ราง 2 ช่อง OK / NG
    plain = THEME == "normal"     # ธีมอื่นใช้สีตัวถังของธีมนั้น
    for x in (10, 70, 132):
        c.r(x, H - 9, 6, 7, DK2 if plain else CH_LOW)
    for lane, (y, tone) in enumerate(((8, GR), (27, RD))):
        c.o(0, y, W, 15, DK2 if plain else CH_FRONT)
        c.r(1, y + 1, W - 2, 2, ST3 if plain else RIM)
        c.r(1, y + 12, W - 2, 2, ST if plain else CH_TOP)
        for i in range(-8, W, 8):
            c.r(i + (f * 2) % 8 + 1, y + 3, 2, 9, DK)
        base = (f * 6 + lane * 30)
        for k in range(3):
            x = (base + k * 54) % (W - 26) + 3
            pcb(c, x, y + 4, 20, 7)
        c.r(W - 9, y - 3, 6, 5, tone); c.r(W - 9, y - 3, 6, 1, W1)
    c.r(0, 6, W, 2, A1)


def milling(c, f):
    W, H = 150, 85
    chassis(c, 0, 0, W, H, A1)
    window(c, 8, 14, 96, 58)
    c.r(12, 60, 88, 8, ST2); c.r(12, 60, 88, 1, ST)
    pcb(c, 22, 54, 68, 6)
    # รางเครื่องกัด + หัวสปินเดิล วิ่งตามแนว
    c.r(12, 20, 88, 4, ST3); c.r(12, 20, 88, 1, W1)
    x = [30, 46, 62, 46][f]
    c.r(x, 18, 16, 12, W2); c.r(x, 18, 16, 1, W1); c.r(x, 29, 16, 1, ST2)
    c.r(x + 4, 30, 8, 10, ST); c.r(x + 4, 30, 2, 10, ST3)
    c.r(x + 7, 40, 2, 13, ST2)
    # เศษกัด
    for i, (dx, dy) in enumerate(((-3, 0), (4, -1), (-5, -3), (6, -3))):
        if (f + i) % 2 == 0:
            c.p(x + 8 + dx, 52 + dy, AM2)
    glass(c, 8, 14, 96, 58)
    screen(c, 110, 14, 32, 22, f, "lines")
    buttons(c, 116, 41, f)
    # ท่อดูดฝุ่น
    c.r(110, 50, 32, 18, CH_LOW); vents(c, 113, 53, 26, 6)


def unload(c, f):
    W, H = 150, 75
    chassis(c, 0, 0, W, H, A1)
    window(c, 8, 13, 100, 49)
    c.r(12, 52, 92, 6, ST2); c.r(12, 52, 92, 1, ST)
    # กอง tray ด้านขวา
    for i in range(4):
        c.r(74, 47 - i * 4, 26, 3, ST3 if i % 2 else ST); c.r(78, 45 - i * 4, 18, 2, PCB)
    # หัวหยิบ
    c.r(12, 18, 92, 3, ST3)
    x, drop = [(20, 6), (20, 20), (44, 12), (66, 6)][f]
    c.r(x, 16, 10, 7, W2); c.r(x + 4, 22, 2, drop, ST)
    c.r(x, 22 + drop, 10, 2, ST2); c.r(x, 24 + drop, 2, 3, DK3); c.r(x + 8, 24 + drop, 2, 3, DK3)
    if f in (1, 2):
        pcb(c, x - 2, 27 + drop, 14, 3)
    if f in (0, 3):
        pcb(c, 20, 47, 18, 5)
    glass(c, 8, 13, 100, 49)
    screen(c, 114, 13, 28, 20, f, "bars")
    buttons(c, 118, 38, f); vents(c, 114, 46, 28, 5)


# ---------- EOL ----------
def eol(c, f, mirror=False):
    W, H = 140, 100
    chassis(c, 0, 0, W, H, EC)
    window(c, 8, 14, 94, 72)
    c.r(12, 72, 86, 10, ST2); c.r(12, 72, 86, 1, ST)
    # nest ทดสอบ 3 ตัว
    for i in range(3):
        c.r(16 + i * 28, 62, 22, 10, ST3); c.r(16 + i * 28, 62, 22, 1, W1); pcb(c, 19 + i * 28, 58, 16, 4)
        c.r(26 + i * 28, 66, 3, 3, GR if (f + i) % 2 else GR2)
    # แขนกล 3 ข้อ
    base = (54, 71)
    pose = [((54, 50), (40, 36), (26, 46)), ((54, 50), (60, 32), (78, 42)), ((54, 50), (44, 30), (54, 44)), ((54, 50), (66, 36), (46, 48))][f]
    c.r(48, 66, 13, 6, W3); c.r(48, 66, 13, 1, W1)
    pts = [base] + list(pose)
    for a, b in zip(pts, pts[1:]):
        c.d.line([a, b], fill=W1, width=4)
        c.d.line([a, b], fill=ST, width=1)
    for q in pts[:-1]:
        c.r(q[0] - 3, q[1] - 3, 6, 6, BL)
        c.r(q[0] - 1, q[1] - 1, 2, 2, W1)
    tip = pts[-1]
    c.r(tip[0] - 3, tip[1], 6, 3, DK3); c.r(tip[0] - 3, tip[1] + 3, 1, 3, ST); c.r(tip[0] + 2, tip[1] + 3, 1, 3, ST)
    glass(c, 8, 14, 94, 72)
    screen(c, 108, 14, 25, 18, f, "wave", GR)
    screen(c, 108, 35, 25, 12, f, "ok")
    buttons(c, 110, 52, f)
    vents(c, 108, 60, 25, 8)


# ---------- COMMU / RUN-IN ----------
def commu(c, f):
    W, H = 140, 85
    chassis(c, 0, 0, W, H, CC)
    for i in range(4):
        x = 6 + i * 33
        window(c, x, 14, 29, 44)
        c.r(x + 3, 44, 23, 8, ST2); c.r(x + 3, 44, 23, 1, ST)
        pcb(c, x + 6, 39, 17, 5)
        # เสาสัญญาณ + คลื่น
        c.r(x + 14, 22, 1, 17, ST3)
        wave = (f + i) % 4
        for r in range(1, wave + 1):
            c.p(x + 14 - 1 - r * 2, 21 + r, CY); c.p(x + 14 + 1 + r * 2, 21 + r, CY)
            c.p(x + 14 - r * 2, 20, CY); c.p(x + 14 + r * 2, 20, CY)
        c.r(x + 2, 54, 5, 2, GR if (f + i) % 2 else GR2); c.r(x + 9, 54, 5, 2, CY2 if (f + i) % 3 else DK3)
    screen(c, 6, 61, 96, 15, f, "wave", CY)
    buttons(c, 108, 63, f); vents(c, 107, 69, 26, 3)


def runin(c, f):
    W, H = 140, 75
    chassis(c, 0, 0, W, H, CC)
    for row in range(2):
        for col in range(4):
            x, y = 6 + col * 24, 14 + row * 25
            window(c, x, y, 21, 22)
            glow = (f + row + col) % 3
            c.r(x + 2, y + 2, 17, 18, [(120, 53, 15), (146, 64, 14), (180, 83, 9)][glow])
            c.r(x + 3, y + 12, 15, 3, PCB); c.r(x + 3, y + 15, 15, 1, GOLD)
            c.r(x + 4, y + 4, 2, 2, GR if (f + col) % 2 else GR2)
            c.r(x + 2, y + 18, 17, 1, DK)
    screen(c, 104, 14, 29, 16, f, "bars", AM)
    c.o(104, 33, 29, 7, GL, DK2)
    c.r(105, 34, 10 + f * 3, 5, RD)
    buttons(c, 108, 45, f); vents(c, 104, 52, 29, 5)


# ---------- AUTOMATION 2: 11 สถานี ----------
STATIONS = {}


def st(name):
    def deco(fn):
        STATIONS[name] = fn
        return fn
    return deco


def module(c, f, fn):
    W, H = 125, 39
    c.r(1, H - 2, W - 1, 2, (0, 0, 0, 100))
    c.o(0, 0, W, H - 1, CH_FRONT, RIM)
    c.r(1, 1, W - 2, 3, CH_TOP); c.r(1, 4, W - 2, 1, CH_LOW)
    c.r(1, H - 3, W - 2, 1, CH_LOWER)
    c.r(0, 0, 3, H - 1, A2C)
    theme_deco(c, 3, 0, W - 3, H - 1, False)
    window(c, 6, 6, 48, 29)
    c.r(8, 29, 44, 4, ST2); c.r(8, 29, 44, 1, ST)
    fn(c, f)
    glass(c, 6, 6, 48, 29)


@st("loadcar")
def _(c, f):
    x = [10, 16, 22, 28][f]
    c.r(x, 25, 20, 4, ST3); c.r(x + 2, 23, 16, 2, PCB); c.r(x + 1, 28, 2, 1, DK3); c.r(x + 16, 28, 2, 1, DK3)
    c.r(10, 9, 40, 2, ST3); c.r(x + 8, 11, 2, 8 + f % 2 * 2, ST)


@st("dustrm")
def _(c, f):
    c.r(24, 8, 12, 5, ST3); c.r(27, 13, 6, 6, ST)
    pcb(c, 14, 26, 32, 3)
    for i in range(6):
        px = 16 + (i * 7 + f * 3) % 28
        py = 15 + (i * 5 + f * 2) % 10
        c.p(px, py, W1)


@st("printlbl")
def _(c, f):
    c.r(11, 10, 20, 13, W3); c.r(11, 10, 20, 1, W1); c.r(14, 13, 8, 4, GL)
    c.r(31, 17, 2 + f * 3, 2, W1)
    pcb(c, 24, 26, 26, 3); c.r(40, 25, 6, 2, W1)


@st("pressfit")
def _(c, f):
    d = [0, 3, 6, 3][f]
    c.r(12, 8, 3, 21, ST2); c.r(45, 8, 3, 21, ST2); c.r(12, 8, 36, 3, ST)
    c.r(27, 11, 6, 3 + d, ST3); c.r(22, 14 + d, 16, 4, W3)
    pcb(c, 18, 26, 24, 3)


@st("heatstake")
def _(c, f):
    d = [0, 2, 4, 2][f]
    c.r(26, 8, 8, 8 + d, ST)
    for i in range(3):
        c.r(16 + i * 13, 16 + d, 3, 5, RD if f in (1, 2) else OR)
        c.r(14 + i * 13, 22 + d, 7, 1, (248, 113, 113, 120) if f == 2 else (0, 0, 0, 0))
    pcb(c, 14, 26, 32, 3)


@st("assycov")
def _(c, f):
    d = [0, 4, 8, 4][f]
    c.r(13, 10 + d, 34, 5, W3); c.r(13, 10 + d, 34, 1, W1)
    c.r(29, 8, 2, 2 + d, ST)
    pcb(c, 15, 26, 30, 3)


@st("dispense")
def _(c, f):
    x = [16, 24, 32, 40][f]
    c.r(x - 3, 8, 8, 10, ST3); c.r(x, 18, 2, 6, ST2)
    pcb(c, 12, 26, 36, 3)
    c.r(13, 25, x - 12, 1, CY)


@st("uvcure")
def _(c, f):
    c.r(10, 8, 40, 5, DK3)
    for i in range(0, 38, 3):
        c.r(11 + i, 13, 2, 1, VI2)
    for y in range(14, 25):
        c.r(12, y, 36, 1, (139, 92, 246, 60 if (y + f) % 2 else 30))
    pcb(c, 14, 26, 32, 3)


@st("aoiuv")
def _(c, f):
    x = [14, 24, 34, 24][f]
    c.r(x, 8, 10, 8, ST3); c.r(x + 2, 16, 6, 2, GL); c.r(x + 3, 16, 3, 1, CY)
    c.r(x + 4, 18, 2, 7, (56, 189, 248, 110))
    pcb(c, 12, 26, 36, 3)


@st("leakage")
def _(c, f):
    c.o(12, 9, 16, 14, W1)
    a = [-2, 0, 2, 0][f]
    c.line(20, 16, 20 + a * 2, 11, RD)
    c.r(32, 12, 14, 12, ST); c.r(32, 12, 14, 1, ST3)
    c.r(36, 8, 2, 4, ST2); c.r(42, 8, 2, 4, ST2)
    pcb(c, 30, 25, 18, 3)


@st("okngsep")
def _(c, f):
    c.r(30, 8, 2, 8, ST)
    d = [(-7, GR), (-7, GR), (7, RD), (7, GR)][f]
    c.r(25, 16, 12, 2, ST3)
    c.line(30, 16, 30 + d[0], 23, ST3)
    c.r(9, 24, 18, 5, GR2); c.r(33, 24, 18, 5, (153, 27, 27))
    pcb(c, (13 if d[0] < 0 else 37), 22, 10, 2)


# ---------- ห้อง ENGINEER BASE ----------
def base_room(c, f):
    W, H = 160, 180
    c.o(0, 0, W, H, ROOM["floor"], RIM)
    for y in range(32, H - 3, 12):
        for x in range(3, W - 3, 12):
            c.r(x, y, 11, 11, ROOM["tile"])
    c.r(1, 1, W - 2, 30, ROOM["wall"]); c.r(1, 1, W - 2, 3, CH_TOP); c.r(1, 30, W - 2, 2, CH_LOWER); c.r(1, 4, W - 2, 2, (59, 130, 246))
    c.r(0, 0, 3, H, RIM); c.r(W - 3, 0, 3, H, RIM); c.r(0, H - 3, W, 3, RIM); c.r(0, 0, W, 2, RIM)
    # ประตูผนังขวา เรืองแสง
    c.r(W - 3, 132, 3, 24, (56, 189, 248)); c.r(W - 3, 131, 3, 1, W1); c.r(W - 3, 156, 3, 1, W1)
    # หน้าต่างกลางคืน
    for wx in (8, 122):
        c.o(wx, 8, 30, 18, ROOM["win"], RIM)
        c.r(wx + 14, 9, 2, 16, RIM)
        for i in range(5):
            c.p(wx + 3 + i * 5, 11 + (i * 7 + wx) % 11, W1)
    # ชั้นวาง + ต้นไม้ + ตู้
    c.o(6, 34, 24, 34, CH_LOW, RIM)
    for y, col in ((38, (59, 130, 246)), (47, AM), (56, (45, 212, 191))):
        c.r(8, y + 7, 20, 1, RIM)
        for i in range(5):
            c.r(9 + i * 4, y + (i % 2), 3, 7 - (i % 2), col if i % 2 else ST2)
    c.r(36, 30, 6, 3, OR); c.r(35, 21, 8, 9, GR2); c.r(37, 19, 4, 4, GR)
    c.o(132, 34, 22, 22, CH_LOW, RIM); c.r(135, 38, 16, 4, GL); c.r(135, 44, 16, 2, RIM); c.p(150, 50, GR if f % 2 else GR2)
    # โต๊ะยาว + จอ 3 จอ
    c.r(38, 66, 92, 3, (0, 0, 0, 110))
    c.o(36, 44, 94, 22, CH_TOP, RIM); c.r(37, 62, 92, 3, CH_LOW); c.r(40, 66, 5, 8, ST2); c.r(121, 66, 5, 8, ST2)
    for i, k in enumerate(("bars", "wave", "lines")):
        x = 42 + i * 28
        screen(c, x, 28, 26, 16, f + i, k, [CY, GR, VI2][i])
        c.r(x + 11, 44, 4, 3, ST2)
    c.r(58, 51, 24, 5, DK); c.r(59, 52, 22, 3, DK2); c.r(86, 52, 5, 4, ST2); c.r(46, 51, 6, 5, ST2)
    c.r(112, 49, 6, 7, OR); c.r(113, 50, 4, 2, AM2)
    # เก้าอี้
    c.r(70, 72, 16, 3, (0, 0, 0, 110))
    c.o(66, 62, 20, 14, DK, RIM); c.r(68, 64, 16, 3, DK2)
    c.r(75, 76, 2, 5, ST2); c.r(69, 81, 14, 2, DK2)
    # พรมพื้นที่พัก
    c.r(26, 110, 108, 44, ROOM["rug"]); c.r(26, 110, 108, 1, ROOM["rug2"]); c.r(26, 153, 108, 1, ROOM["rug2"])


# ---------- ตัวละคร ----------
OLC = (4, 6, 10)
CW, CH = 28, 40
# สีชุด (4 พ.ย. 2026 หน้างาน: "ENGINEER ต้องสีดำเสมอ แล้ว PRODUCTION สีขาวเสมอ") ทุกธีมรวมธีมปกติ ธีมเปลี่ยนแค่ทรงชุด · ช่างเหลือสีประจำตัวแค่เส้นเล็ก ๆ (AC) ไว้แยกคน
BLK, BLK2, BLK3 = (30, 32, 38), (22, 24, 29), (14, 15, 18)
WHT, WHT2, WHT3 = (240, 243, 248), (216, 222, 232), (176, 186, 200)
RIM_ENG = (112, 120, 136)


def costume(c, view, cx, bob, P):
    """ของแต่งตามธีมทับหัวและลำตัว · ช่างคงสีประจำตัว (AC) ไว้ แยกคนได้เหมือนเดิม · Production ต่างจากช่างทุกธีม"""
    eng, AC = P["kind"] == "eng", P["ac"]
    if THEME == "space":        # หมวกอวกาศ + เป้ออกซิเจน
        shell = BLK if eng else WHT
        pack = BLK2 if eng else WHT2
        visor = (44, 84, 128) if eng else (14, 24, 44)
        if view == "back":
            c.o(cx - 5, 16 + bob, 11, 9, pack, OLC); c.r(cx - 3, 18 + bob, 7, 1, AC)
        elif view == "side":
            c.o(cx + 4, 16 + bob, 5, 9, pack, OLC)
        c.o(cx - 7, 1 + bob, 15, 14, shell, OLC)
        if view == "front":
            c.r(cx - 5, 4 + bob, 11, 8, visor); c.r(cx - 4, 5 + bob, 3, 1, (186, 230, 253)); c.p(cx - 4, 6 + bob, (186, 230, 253))
        elif view == "side":
            c.r(cx - 6, 4 + bob, 7, 8, visor); c.r(cx - 5, 5 + bob, 2, 1, (186, 230, 253))
        else:
            c.r(cx - 5, 5 + bob, 11, 2, BLK3 if eng else WHT3)
        c.r(cx - 6, 12 + bob, 13, 1, AC)
    elif THEME == "forest":     # ช่าง = หมวกปีกเจ้าหน้าที่ป่าไม้ · Production = หมวกฟาง + ผ้ากันเปื้อนเขียว
        hat, band = (BLK, AC) if eng else (WHT, WHT3)
        c.r(cx - 5, 1 + bob, 11, 5, hat); c.r(cx - 5, 5 + bob, 11, 1, band); c.r(cx - 8, 6 + bob, 17, 2, hat)
        c.r(cx - 8, 7 + bob, 17, 1, BLK3 if eng else WHT3)
        c.r(cx - 8, 6 + bob, 1, 2, OLC if eng else WHT3); c.r(cx + 8, 6 + bob, 1, 2, OLC if eng else WHT3)
        if not eng and view == "front":
            c.r(cx - 3, 18 + bob, 7, 11, WHT2); c.r(cx - 1, 15 + bob, 3, 3, WHT2); c.r(cx - 3, 21 + bob, 7, 1, WHT3)
    elif THEME == "ocean":      # ช่าง = นักดำน้ำ ฮู้ด แว่น ท่อหายใจ ถัง · Production = กะลาสี หมวกขาว เสื้อลายขวาง
        if eng:
            hood = BLK
            if view == "back":
                c.o(cx - 3, 15 + bob, 7, 11, BLK2, OLC); c.r(cx - 2, 18 + bob, 5, 1, AC); c.r(cx - 1, 14 + bob, 3, 1, ST)
            elif view == "side":
                c.o(cx + 4, 15 + bob, 5, 11, BLK2, OLC); c.r(cx + 5, 18 + bob, 3, 1, AC)
            c.r(cx - 6, 2 + bob, 13, 5, hood)
            if view == "front":
                c.r(cx - 6, 7 + bob, 13, 4, AC); c.r(cx - 5, 8 + bob, 11, 2, (14, 40, 66)); c.r(cx - 4, 8 + bob, 2, 1, W1)
                c.r(cx + 6, 1 + bob, 2, 10, AC)
            elif view == "side":
                c.r(cx - 6, 7 + bob, 7, 4, AC); c.r(cx - 5, 8 + bob, 5, 2, (14, 40, 66)); c.r(cx + 2, 1 + bob, 2, 10, AC)
            else:
                c.r(cx - 6, 3 + bob, 13, 11, hood); c.r(cx - 6, 8 + bob, 13, 1, AC)
        else:
            navy = WHT3     # ลายขวางสีเทาอ่อน ชุดยังอ่านเป็นสีขาว
            x0, wd = (cx - 3, 8) if view == "side" else (cx - 5, 11)
            for j in range(18, 29, 3):
                c.r(x0, j + bob, wd, 1, navy)
            c.r(cx - 6, 2 + bob, 13, 4, WHT); c.r(cx - 6, 5 + bob, 13, 1, navy); c.r(cx - 3, 1 + bob, 7, 1, WHT)


def person(c, view, f, P):
    """view = front / side / back · f = -1 ยืน · 0..3 เดิน (ก้าว สวน ก้าวอีกข้าง สวน)"""
    cx, base = 14, 38
    eng = P["kind"] == "eng"
    J, J2, AC, PA, BO, SK, HA, HA2 = P["j"], P["j2"], P["ac"], P["pa"], P["bo"], P["sk"], P["ha"], P["ha2"]
    bob = 1 if f in (0, 2) else 0
    c.r(cx - 7, base - 1, 15, 2, (0, 0, 0, 120))

    def leg(x, lift, col=PA, boot=BO):
        y0, ln = 26, 12 - lift
        c.r(x, y0, 4, ln - 3, col); c.r(x, y0, 1, ln - 3, tuple(min(255, v + 18) for v in col))
        c.r(x - (1 if view == "side" else 0), y0 + ln - 3, 5 if view == "side" else 4, 3, boot)
        c.r(x, y0 + ln - 1, 4, 1, AC if eng else WHT3)
        if eng:      # ขาไม่มีกรอบเหมือนลำตัว
            c.r(x, y0, 1, ln - 1, RIM_ENG); c.r(x + 3, y0, 1, ln - 1, RIM_ENG)

    if view in ("front", "back"):
        leg(cx - 5, 3 if f == 0 else 1 if f == 3 else 0)
        leg(cx + 1, 3 if f == 2 else 1 if f == 1 else 0)
        tlen = 12 if eng else 16
        sw = {0: -1, 2: 1}.get(f, 0)
        for ax, d in ((cx - 9, sw), (cx + 6, -sw)):
            c.o(ax, 16 + bob + d, 4, 9, J2, OLC)
            c.r(ax + 1, 24 + bob + d, 2, 2, SK)
        c.o(cx - 6, 15 + bob, 13, tlen, J, OLC)
        c.r(cx - 5, 16 + bob, 2, 1, AC); c.r(cx + 4, 16 + bob, 2, 1, AC)
        if view == "front":
            c.r(cx, 17 + bob, 1, tlen - 3, AC)
            c.r(cx - 4, 19 + bob, 3, 2, AC)
            if eng:
                c.r(cx - 5, 25 + bob, 11, 1, OLC); c.r(cx - 1, 25 + bob, 3, 1, AM2)
        else:
            c.r(cx - 3, 18 + bob, 7, 2, AC); c.r(cx - 1, 21 + bob, 3, 1, AC)
            if eng:
                c.r(cx - 5, 25 + bob, 11, 1, OLC)
        # หัว
        if P.get("pony") and view == "back":
            c.r(cx - 1, 9 + bob, 3, 11, HA2)
        c.o(cx - 6, 3 + bob, 13, 12, SK if view == "front" else HA, OLC)
        if eng:
            c.r(cx - 6, 2 + bob, 13, 5, HA); c.r(cx - 5, 2 + bob, 3, 1, HA2); c.r(cx + 2, 2 + bob, 3, 1, HA2)
            for i in range(0, 13, 3):
                c.p(cx - 6 + i, 1 + bob, HA)
            if view == "front":
                c.r(cx - 5, 8 + bob, 11, 2, AC); c.r(cx - 4, 8 + bob, 3, 1, W1)
                c.r(cx - 2, 12 + bob, 5, 1, tuple(max(0, v - 40) for v in SK))
            else:
                c.r(cx - 5, 8 + bob, 11, 1, AC)
            c.r(cx - 7, 7 + bob, 2, 4, AC); c.r(cx + 6, 7 + bob, 2, 4, AC)
            if P.get("pony") and view == "front":
                c.r(cx - 6, 6 + bob, 2, 8, HA); c.r(cx + 5, 6 + bob, 2, 8, HA)
        else:
            c.r(cx - 6, 2 + bob, 13, 5, WHT); c.r(cx - 6, 6 + bob, 13, 1, AC)
            if view == "front":
                c.r(cx - 3, 9 + bob, 2, 2, OLC); c.r(cx + 2, 9 + bob, 2, 2, OLC)
                c.r(cx - 5, 11 + bob, 2, 1, (244, 170, 150)); c.r(cx + 4, 11 + bob, 2, 1, (244, 170, 150))
            else:
                c.r(cx - 1, 11 + bob, 3, 6, HA)
    else:
        # ด้านข้าง หันซ้าย
        off = {0: (-3, 3), 1: (0, 0), 2: (3, -3), 3: (0, 0)}.get(f, (0, 0))
        lift = {0: (0, 2), 1: (2, 0), 2: (2, 0), 3: (0, 2)}.get(f, (0, 0))
        back_col = tuple(max(0, v - 14) for v in PA)
        leg(cx - 1 + off[1], lift[1], back_col, tuple(max(0, v - 8) for v in BO))
        leg(cx - 2 + off[0], lift[0])
        tlen = 12 if eng else 16
        c.o(cx - 4, 15 + bob, 10, tlen, J, OLC)
        c.r(cx - 3, 18 + bob, 2, 2, AC)
        if eng:
            c.r(cx - 3, 25 + bob, 8, 1, OLC)
        a = {0: 3, 1: 0, 2: -3, 3: 0}.get(f, 0)
        c.o(cx - 1 + a, 16 + bob, 4, 9, J2, OLC)
        c.r(cx + a, 24 + bob, 2, 2, SK)
        c.r(cx + a, 17 + bob, 2, 1, AC)
        if P.get("pony"):
            c.r(cx + 6, 6 + bob, 3, 11, HA2); c.r(cx + 7, 6 + bob, 2, 1, HA)
        c.o(cx - 6, 3 + bob, 13, 12, SK, OLC)
        if eng:
            c.r(cx - 6, 2 + bob, 13, 4, HA); c.r(cx, 2 + bob, 7, 10, HA); c.r(cx + 1, 2 + bob, 3, 1, HA2)
            for i in range(0, 13, 3):
                c.p(cx - 6 + i, 1 + bob, HA)
            c.r(cx - 6, 8 + bob, 7, 2, AC); c.r(cx - 5, 8 + bob, 2, 1, W1)
            c.r(cx + 1, 7 + bob, 2, 4, AC)
        else:
            c.r(cx - 6, 2 + bob, 13, 5, WHT); c.r(cx - 6, 6 + bob, 13, 1, AC)
            c.r(cx, 7 + bob, 6, 6, HA)
            c.r(cx - 4, 9 + bob, 2, 2, OLC); c.r(cx - 3, 11 + bob, 2, 1, (244, 170, 150))
    costume(c, view, cx, bob, P)


def char_sheet(name, P):
    global OLC
    OLC = RIM_ENG if P["kind"] == "eng" else (4, 6, 10)
    s = Image.new("RGBA", (CW * 5, CH * 3), (0, 0, 0, 0))
    for r, view in enumerate(("front", "side", "back")):
        for k, f in enumerate((-1, 0, 1, 2, 3)):
            c = C(CW, CH)
            person(c, view, f, P)
            s.alpha_composite(c.im, (k * CW, r * CH))
    s = s.resize((s.width * SCALE, s.height * SCALE), Image.NEAREST)
    s.save(os.path.join(OUT, "c_" + name + ".png"), optimize=True)


def eng_p(ac, ha, ha2, sk=(240, 196, 160), pony=False):
    # ทรงผม/หมวกดำทุกคน · ผมหางม้าของช่างหญิงคงสีเดิม เป็นผมไม่ใช่ชุด · ธีมอวกาศ/ทะเลมีหมวกครอบ ไม่มีหางม้า
    return {"kind": "eng", "j": BLK, "j2": BLK2, "ac": ac, "pa": BLK2, "bo": BLK3, "sk": sk, "ha": BLK, "ha2": ha2 if pony else (58, 62, 72), "pony": pony and THEME not in ("space", "ocean")}


def prod_p(ha, ha2):
    return {"kind": "prod", "j": WHT, "j2": WHT2, "ac": WHT3, "pa": WHT2, "bo": WHT3, "sk": (244, 208, 178), "ha": ha, "ha2": ha2, "pony": THEME not in ("space", "ocean")}


CHARS = {
    # กะเช้า ชาย 4 · กะดึก ชาย 2 หญิง 1 — แต่ละคนสีประจำตัวไม่ซ้ำ เปลี่ยนกะแล้วเห็นว่าคนละชุด
    "m1": eng_p((34, 211, 238), (22, 26, 36), (70, 86, 110)),
    "m2": eng_p((163, 230, 53), (58, 38, 24), (110, 74, 44)),
    "m3": eng_p((251, 191, 36), (30, 41, 80), (59, 82, 150), (222, 170, 130)),
    "m4": eng_p((251, 113, 133), (150, 160, 175), (215, 222, 232)),
    "m5": eng_p((167, 139, 250), (24, 22, 40), (80, 70, 130)),
    "m6": eng_p((45, 212, 191), (90, 40, 26), (150, 74, 46), (222, 170, 130)),
    "f1": eng_p((244, 114, 182), (76, 29, 100), (150, 70, 190), pony=True),
    "p1": prod_p((70, 42, 28), (110, 70, 44)),
    "p2": prod_p((30, 28, 34), (80, 76, 90)),
}


MACHINES = {
    "ict": (ict, 150, 85), "fct": (fct, 150, 85), "flip": (flip, 150, 65), "conveyor": (conveyor, 150, 50),
    "milling": (milling, 150, 85), "unload": (unload, 150, 75),
    "eol3": (lambda c, f: eol(c, f), 140, 100), "eol4": (lambda c, f: eol(c, (f + 2) % 4), 140, 100),
    "commu": (commu, 140, 85), "runin": (runin, 140, 75), "base": (base_room, 160, 180),
}
for n, (fn, w, h) in MACHINES.items():
    sheet(n, fn, w, h)
for n, fn in STATIONS.items():
    sheet("st_" + n, lambda c, f, fn=fn: module(c, f, fn), 125, 39)
for n, P in CHARS.items():
    char_sheet(n, P)

# แผ่นตรวจ (เฟรม 0 และ 1)
chk = Image.new("RGBA", (1500, 1400), (11, 15, 21, 255))
x, y, rowh = 10, 10, 0
for n in list(MACHINES) + ["st_" + k for k in list(STATIONS)[:4]]:
    s = Image.open(os.path.join(OUT, n + ".png"))
    w = s.width // F
    fr = s.crop((w, 0, w * 2, s.height))
    if x + w > 1490:
        x, y, rowh = 10, y + rowh + 10, 0
    chk.alpha_composite(fr, (x, y))
    x += w + 10
    rowh = max(rowh, fr.height)
y += rowh + 10
x = 10
for n in CHARS:
    s2 = Image.open(os.path.join(OUT, "c_" + n + ".png"))
    if x + s2.width > 1490:
        x, y = 10, y + s2.height + 10
    chk.alpha_composite(s2, (x, y))
    x += s2.width + 10
if len(sys.argv) > 2:   # แผ่นตรวจ เขียนนอก public เท่านั้น
    chk.crop((0, 0, 1500, y + 250)).save(sys.argv[2])
print("ok", len(os.listdir(OUT)), sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024, "KB")
