import React, { useState } from "react";
import { History, CheckCircle2, AlertOctagon, Calendar, User, Search } from "lucide-react";

export function CheckHistory({ checks }) {
  const [search, setSearch] = useState("");

  const filtered = checks.filter(
    (c) =>
      !search ||
      c.machine_code.toLowerCase().includes(search.toLowerCase()) ||
      c.inspector.toLowerCase().includes(search.toLowerCase()) ||
      c.zone.toLowerCase().includes(search.toLowerCase()) ||
      c.date.includes(search)
  );

  return (
    <div className="space-y-4">
      {/* Header and Filter */}
      <div className="bg-slate-900/80 border border-slate-800 p-4 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="ค้นหาตามรหัสเครื่องจักร, ผู้ตรวจเช็ค, หรือวันที่..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>
        <div className="text-xs text-slate-400">
          ประวัติการตรวจเช็คทั้งหมด: <span className="font-semibold text-slate-200">{filtered.length}</span> รายการ
        </div>
      </div>

      {/* History Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-800/90 text-slate-300 border-b border-slate-700/80 text-xs font-semibold">
              <tr>
                <th className="py-3.5 px-4">วันที่ตรวจ</th>
                <th className="py-3.5 px-4">กะ</th>
                <th className="py-3.5 px-4">รหัสเครื่องจักร</th>
                <th className="py-3.5 px-4">โซน</th>
                <th className="py-3.5 px-4">ผู้ตรวจเช็ค</th>
                <th className="py-3.5 px-4">ผลการประเมิน</th>
                <th className="py-3.5 px-4">รายละเอียดคะแนน (O/X)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-300">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-12 text-slate-400">
                    ยังไม่มีข้อมูลประวัติการตรวจเช็ค
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  let parsedScores = {};
                  try {
                    parsedScores = JSON.parse(c.score_items_json || "{}");
                  } catch (e) {}

                  return (
                    <tr key={c.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 px-4 font-mono text-xs whitespace-nowrap text-slate-300">
                        {c.date}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded text-xs bg-slate-800 border border-slate-700 text-slate-300">
                          {c.shift}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono font-medium text-blue-400 whitespace-nowrap">
                        {c.machine_code}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                        {c.zone}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-200 whitespace-nowrap">
                        {c.inspector}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {c.status === "PASS" ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> ผ่าน (PASS)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            <AlertOctagon className="w-3.5 h-3.5 mr-1" /> ไม่ผ่าน (FAIL)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center space-x-1.5 font-mono text-xs">
                          {Object.entries(parsedScores).map(([key, val]) => (
                            <span
                              key={key}
                              className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${
                                val === "O"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-rose-500/20 text-rose-300"
                              }`}
                            >
                              ข้อ {key}:{val}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
