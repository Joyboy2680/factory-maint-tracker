import React, { useState } from "react";
import { X, CheckCircle2, AlertOctagon, ClipboardCheck, User, Calendar, Sun, Moon } from "lucide-react";

export function DailyCheckModal({ machine, isOpen, onClose, onSuccess, api }) {
  if (!isOpen || !machine) return null;

  const defaultQuestions = [
    { id: "1", title: "การรั่วซึมของลมและระบบหล่อลื่น (Pneumatic & Oil Leakage)", desc: "ตรวจสอบแรงดันลม สายลม และข้อต่อไม่มีลมรั่วหรือคราบน้ำมัน" },
    { id: "2", title: "เสียงและการสั่นสะเทือนของมอเตอร์/ลูกปืน (Noise & Vibration)", desc: "ขณะเดินเครื่องไม่มีเสียงดังผิดปกติหรือสั่นสะเทือนเกินมาตรฐาน" },
    { id: "3", title: "ปุ่มหยุดฉุกเฉินและเซนเซอร์ความปลอดภัย (E-Stop & Safety Guard)", desc: "ปุ่ม E-Stop ทำงานหยุดเครื่องได้ทันที Safety Cover ปิดสนิท" },
    { id: "4", title: "ความสะอาดและระบายความร้อน (Cooling & Cleanliness)", desc: "พัดลมระบายความร้อนทำงาน แผงวงจรไม่มีฝุ่นหนา ไม่มีเศษชิ้นงานติดขัด" },
    { id: "5", title: "สัญญาณไฟและไฟแสดงสถานะ (Tower Lamp & Sensor LEDs)", desc: "ไฟเขียว/เหลือง/แดง และไฟเซนเซอร์ติดชัดเจนครบถ้วน" },
  ];

  const [shift, setShift] = useState("DAY");
  const [inspector, setInspector] = useState("Technician");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [scores, setScores] = useState({
    "1": "O",
    "2": "O",
    "3": "O",
    "4": "O",
    "5": "O",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleScoreChange = (qId, val) => {
    setScores((prev) => ({ ...prev, [qId]: val }));
  };

  // Determine pass or fail based on scores
  const hasFail = Object.values(scores).includes("X");
  const overallStatus = hasFail ? "FAIL" : "PASS";

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      await api.createDailyCheck({
        machine_code: machine.code,
        date: date,
        shift: shift,
        inspector: inspector,
        scores: scores,
        status: overallStatus,
      });

      // Also update machine status to RUNNING if pass, or PM_DUE if fail
      await api.updateMachineStatus(
        machine.code, 
        overallStatus === "PASS" ? "RUNNING" : "PM_DUE", 
        overallStatus === "PASS" ? `ตรวจเช็คประจำวันผ่าน (${shift})` : `พบความผิดปกติจากการตรวจ (${shift})`
      );

      onSuccess();
      onClose();
    } catch (err) {
      setError(err.message || "เกิดข้อผิดพลาดในการบันทึกข้อมูล");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-800 bg-slate-800/40">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100 flex items-center space-x-2">
                <span>บันทึกตรวจเช็คประจำวัน (Daily Inspection)</span>
              </h3>
              <div className="flex items-center space-x-2 text-xs text-slate-400 mt-0.5">
                <span className="font-mono font-semibold text-blue-400">{machine.code}</span>
                <span>•</span>
                <span>{machine.name}</span>
                <span>•</span>
                <span className="px-1.5 py-0.2 rounded bg-slate-800 border border-slate-700 text-slate-300">
                  {machine.zone}
                </span>
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2">
              <AlertOctagon className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Meta Info: Date, Shift, Inspector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-800/50 border border-slate-800">
            <div>
              <label className="block text-xs text-slate-400 mb-1 flex items-center space-x-1">
                <Calendar className="w-3.5 h-3.5" />
                <span>วันที่ตรวจ</span>
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
                required
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1 flex items-center space-x-1">
                {shift === "DAY" ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-indigo-400" />}
                <span>กะการทำงาน</span>
              </label>
              <select
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="DAY">DAY (กะกลางวัน)</option>
                <option value="NIGHT">NIGHT (กะกลางคืน)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1 flex items-center space-x-1">
                <User className="w-3.5 h-3.5" />
                <span>ผู้ตรวจเช็ค</span>
              </label>
              <input
                type="text"
                value={inspector}
                onChange={(e) => setInspector(e.target.value)}
                placeholder="ชื่อช่างซ่อมบำรุง"
                className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
                required
              />
            </div>
          </div>

          {/* Inspection Items */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              รายการตรวจเช็ค 5 ข้อมาตรฐาน TPM
            </h4>

            {defaultQuestions.map((q) => (
              <div
                key={q.id}
                className="p-3.5 rounded-xl bg-slate-800/40 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-700 transition"
              >
                <div className="space-y-0.5 max-w-md">
                  <div className="text-sm font-medium text-slate-200">
                    <span className="text-blue-400 font-mono mr-1.5">{q.id}.</span>
                    {q.title}
                  </div>
                  <div className="text-xs text-slate-400">{q.desc}</div>
                </div>

                {/* O / X Radio Buttons */}
                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleScoreChange(q.id, "O")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 cursor-pointer transition ${
                      scores[q.id] === "O"
                        ? "bg-emerald-600 text-white shadow-lg shadow-emerald-600/30"
                        : "bg-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>ปกติ (O)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleScoreChange(q.id, "X")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 cursor-pointer transition ${
                      scores[q.id] === "X"
                        ? "bg-rose-600 text-white shadow-lg shadow-rose-600/30"
                        : "bg-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <AlertOctagon className="w-3.5 h-3.5" />
                    <span>ผิดปกติ (X)</span>
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Result Status Preview */}
          <div className={`p-4 rounded-xl border flex items-center justify-between ${
            overallStatus === "PASS"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
              : "bg-rose-500/10 border-rose-500/30 text-rose-300"
          }`}>
            <div className="flex items-center space-x-2">
              {overallStatus === "PASS" ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
              ) : (
                <AlertOctagon className="w-5 h-5 text-rose-400" />
              )}
              <div>
                <div className="text-sm font-bold">
                  ผลการประเมินรวม: {overallStatus === "PASS" ? "ผ่านเกณฑ์ (PASS)" : "ไม่ผ่านเกณฑ์ (FAIL)"}
                </div>
                <div className="text-xs text-slate-400">
                  {overallStatus === "PASS" 
                    ? "เครื่องจักรพร้อมเดินงานต่อตามปกติ" 
                    : "เครื่องจักรจะถูกเปลี่ยนสถานะเป็น PM_DUE เพื่อรอซ่อมบำรุง"}
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end space-x-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-lg shadow-blue-600/30 transition flex items-center space-x-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <span>กำลังบันทึก...</span>
              ) : (
                <>
                  <ClipboardCheck className="w-4 h-4" />
                  <span>บันทึกผลการตรวจ</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
