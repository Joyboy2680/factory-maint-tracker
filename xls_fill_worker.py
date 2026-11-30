#!/usr/bin/env python3
"""xls_fill_worker.py - fill an original .xls form with check results using LibreOffice,
preserving every image/rotation exactly. Self-contained: launches its own headless soffice.
Usage:  python3 xls_fill_worker.py <job.json>"""
import sys, os, json, time, subprocess, random

def pv(name, val):
    from com.sun.star.beans import PropertyValue
    p = PropertyValue(); p.Name = name; p.Value = val
    return p

def find_soffice(hint):
    if hint and os.path.exists(hint): return hint
    for c in [hint, "soffice", "libreoffice",
              r"C:\Program Files\LibreOffice\program\soffice.exe",
              r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
              "/usr/bin/soffice", "/usr/bin/libreoffice"]:
        if not c: continue
        if (os.path.sep in c) or (os.name == "nt" and ":" in c):
            if os.path.exists(c): return c
        else: return c
    return "soffice"

def main():
    job = json.load(open(sys.argv[1], "r", encoding="utf-8"))
    soffice = find_soffice(job.get("soffice"))
    port = random.randint(2100, 2999)
    profile = os.path.join(os.path.dirname(os.path.abspath(job["output"])), ".lo_profile_%d" % port)
    prof_url = "file://" + profile.replace("\\", "/")
    proc = subprocess.Popen([soffice, "--headless", "--invisible", "--nologo", "--nofirststartwizard",
        "--norestore", "--nodefault",
        "--accept=socket,host=localhost,port=%d;urp;StarOffice.ComponentContext" % port,
        "-env:UserInstallation=" + prof_url],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import uno
    localContext = uno.getComponentContext()
    resolver = localContext.ServiceManager.createInstanceWithContext(
        "com.sun.star.bridge.UnoUrlResolver", localContext)
    ctx = None
    for _ in range(60):
        try:
            ctx = resolver.resolve("uno:socket,host=localhost,port=%d;urp;StarOffice.ComponentContext" % port)
            break
        except Exception: time.sleep(0.5)
    if ctx is None:
        try: proc.terminate()
        except Exception: pass
        print("ERROR: soffice did not start", file=sys.stderr); sys.exit(2)
    try:
        smgr = ctx.ServiceManager
        desktop = smgr.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
        tpl = os.path.abspath(job["template"]).replace("\\", "/")
        out = os.path.abspath(job["output"]).replace("\\", "/")
        doc = desktop.loadComponentFromURL("file://" + tpl, "_blank", 0, (pv("Hidden", True),))
        try:
            sheets = doc.Sheets
            for w in job["writes"]:
                sh = sheets.getByIndex(int(w["sheet"]))
                cell = sh.getCellByPosition(int(w["col"]), int(w["row"]))
                # anchor: the monthly signature cell may sit inside a merged box -> write to its top-left
                if w.get("anchor"):
                    try:
                        cur = sh.createCursorByRange(cell)
                        cur.collapseToMergedArea()
                        a = cur.getRangeAddress()
                        cell = sh.getCellByPosition(a.StartColumn, a.StartRow)
                    except Exception: pass
                cell.setString(str(w["text"]))
                try:
                    cell.CharFontName = "Trebuchet MS"; cell.CharHeight = 5
                    from com.sun.star.table.CellHoriJustify import CENTER
                    cell.HoriJustify = CENTER
                except Exception: pass
                if w.get("ng"):
                    try: cell.CellBackColor = 0xFFC7CE
                    except Exception: pass
            doc.storeToURL("file://" + out, (pv("FilterName", "MS Excel 97"),))
        finally:
            doc.close(False)
        try: desktop.terminate()
        except Exception: pass
        print("OK", out)
    finally:
        try: proc.terminate()
        except Exception: pass

if __name__ == "__main__":
    main()
