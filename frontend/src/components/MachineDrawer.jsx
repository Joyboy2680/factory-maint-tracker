import React, { useState, useEffect } from "react";
import { 
  X, 
  Cpu, 
  Clock, 
  Activity, 
  AlertTriangle, 
  CheckCircle2, 
  QrCode, 
  FileText,
  History,
  Send
} from "lucide-react";

export function MachineDrawer({ machine, isOpen, onClose, api, onMachineUpdated }) {
  if (!isOpen || !machine) return null;

  const [checks, setChecks] = useState([]);
  const [loadingChecks, setLoadingChecks] = useState(false);
  const [newStatus, setNewStatus] = useState(machine.status);
  const [notes, setNotes] = useState(machine.notes || "");
  const [updating, setUpdating] = useState(false);
  const [updateMsg, setUpdateMsg] = useState(null);

  useEffect(() => {
    setNewStatus(machine.status);
    setNotes(machine.notes || "");
    setUpdateMsg(null);

    // Load recent check history for this machine
    const loadHistory = async () => {
      setLoadingChecks(true);
      try {
        const data = await api.getDailyChecks(machine.code, 10);
        setChecks(data);
      } catch (err) {
        console.error("Failed to load machine checks:", err);
      } finally {
        setLoadingChecks(false);
      }
    };
    loadHistory();
  }, [machine]);

  const handleStatusSave = async () => {
    setUpdating(true);
    setUpdateMsg(null);
    try {
      await api.updateMachineStatus(machine.code, newStatus, notes);
      setUpdateMsg({ type: "success", text: "อัปเดตสถานะสำเร็จแล้ว" });
      onMachineUpdated();
    } catch (err) {
      setUpdateMsg({ type: "error", text: err.message || "อัปเดตไม่สำเร็จ" });
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/60 backdrop-blur-sm animate-fade-in flex justify-end">
      <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full flex flex-col shadow-2xl">
        {/* Drawer Header */}
        <div className="p-5 border-b border-slate-800 bg-slate-800/40 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-mono text-blue-400 font-semibold">{machine.code}</div>
              <h3 className="text-sm font-bold text-slate-100 max-w-[240px] truncate">
                {machine.name}
              </h3>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Key Attributes */}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-800">
              <span className="text-slate-400 block mb-1">โซนการผลิต</span>
              <span className="font-semibold text-slate-200">{machine.zone}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-800">
              <span className="text-slate-400 block mb-1">กลุ่มงาน (Group)</span>
              <span className="font-semibold text-slate-200">{machine.group || "-"}</span>
            </div>
            <div className="p-3 rounded-xl bg-slate-800/50 border border-slate-800 col-span-2">
              <span className="text-slate-400 block mb-1">ตรวจเช็คล่าสุด</span>
              <span className="font-mono text-slate-200">
                {machine.last_inspected_at
                  ? new Date(machine.last_inspected_at).toLocaleString("th-TH")
                  : "ยังไม่มีประวัติการตรวจ"}
              </span>
            </div>
          </div>

          {/* Status Change Form */}
          <div className="p-4 rounded-xl bg-slate-800/40 border border-slate-800 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center space-x-1.5">
              <Activity className="w-3.5 h-3.5 text-blue-400" />
              <span>ปรับสถานะเครื่องจักร</span>
            </h4>

            {updateMsg && (
              <div
                className={`p-2.5 rounded-lg text-xs flex items-center space-x-1.5 ${
                  updateMsg.type === "success"
                    ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/30"
                    : "bg-rose-500/10 text-rose-300 border border-rose-500/30"
                }`}
              >
                <span>{updateMsg.text}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: "RUNNING", label: "ปกติ (RUNNING)", color: "text-emerald-400" },
                { id: "IDLE", label: "สแตนด์บาย (IDLE)", color: "text-slate-300" },
                { id: "PM_DUE", label: "ถึงรอบ PM", color: "text-amber-400" },
                { id: "LINE_STOP", label: "หยุดเดินเครื่อง", color: "text-rose-400" },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setNewStatus(st.id)}
                  className={`p-2 rounded-lg text-xs font-medium text-left border transition cursor-pointer ${
                    newStatus === st.id
                      ? "bg-blue-600/20 border-blue-500 text-white font-semibold"
                      : "bg-slate-800/60 border-slate-700/60 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <span className={st.color}>• </span>
                  {st.label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">บันทึกช่วยจำ / หมายเหตุ</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ระบุอาการผิดปกติ หรือบันทึกการส่งมอบงาน..."
                rows={2}
                className="w-full p-2.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <button
              onClick={handleStatusSave}
              disabled={updating}
              className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow-md shadow-blue-600/20 transition flex items-center justify-center space-x-1.5 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{updating ? "กำลังบันทึก..." : "อัปเดตสถานะ"}</span>
            </button>
          </div>

          {/* QR Code / Digital Identity */}
          <div className="p-4 rounded-xl bg-slate-800/30 border border-slate-800 flex items-center space-x-4">
            <div className="p-2 rounded-lg bg-white shrink-0">
              <QrCode className="w-12 h-12 text-slate-900" />
            </div>
            <div className="text-xs space-y-1">
              <div className="font-semibold text-slate-200">Digital Asset Tag</div>
              <div className="text-slate-400">
                รหัส QR ดิจิทัลสำหรับสแกนด้วยสมาร์ทโฟนเพื่อตรวจเช็คหน้าเครื่อง
              </div>
              <div className="font-mono text-[11px] text-blue-400">{machine.code}</div>
            </div>
          </div>

          {/* Recent Inspection Log */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center space-x-1.5">
              <History className="w-3.5 h-3.5 text-blue-400" />
              <span>ประวัติการตรวจเช็คล่าสุด</span>
            </h4>

            {loadingChecks ? (
              <div className="text-center py-4 text-xs text-slate-400">กำลังโหลดประวัติ...</div>
            ) : checks.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl">
                ยังไม่มีบันทึกการตรวจเช็คสำหรับเครื่องนี้
              </div>
            ) : (
              <div className="space-y-2">
                {checks.map((c) => (
                  <div
                    key={c.id}
                    className="p-3 rounded-lg bg-slate-800/40 border border-slate-800 text-xs flex items-center justify-between"
                  >
                    <div>
                      <div className="flex items-center space-x-2">
                        <span
                          className={`font-semibold ${
                            c.status === "PASS" ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {c.status === "PASS" ? "✓ ผ่าน (PASS)" : "✗ ไม่ผ่าน (FAIL)"}
                        </span>
                        <span className="text-slate-500">•</span>
                        <span className="text-slate-400">กะ {c.shift}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        ผู้ตรวจ: {c.inspector} ({c.date})
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
