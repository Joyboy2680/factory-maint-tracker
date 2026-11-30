import React, { useState } from "react";
import { Wrench, Search, CheckCircle2, AlertCircle } from "lucide-react";

export function FixtureList({ fixtures }) {
  const [search, setSearch] = useState("");

  const filtered = fixtures.filter(
    (f) =>
      !search ||
      f.name.toLowerCase().includes(search.toLowerCase()) ||
      f.code.toLowerCase().includes(search.toLowerCase()) ||
      f.zone.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      {/* Header and Filter */}
      <div className="bg-slate-900/80 border border-slate-800 p-4 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="ค้นหาฟิกซ์เจอร์, รหัสจิ๊ก, โซน..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>
        <div className="text-xs text-slate-400">
          รายการฟิกซ์เจอร์และแม่พิมพ์ทั้งหมด: <span className="font-semibold text-slate-200">{filtered.length}</span> รายการ
        </div>
      </div>

      {/* Grid Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((f) => (
          <div
            key={f.code}
            className="p-4 rounded-xl border border-slate-800 bg-slate-900/80 hover:border-slate-700 transition space-y-3"
          >
            <div className="flex items-start justify-between">
              <div className="p-2 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                <Wrench className="w-4 h-4" />
              </div>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="w-3 h-3 mr-1" /> {f.status}
              </span>
            </div>

            <div>
              <div className="font-mono text-xs font-semibold text-blue-400">{f.code}</div>
              <h4 className="text-sm font-bold text-slate-100 mt-0.5">{f.name}</h4>
            </div>

            <div className="pt-2 border-t border-slate-800 text-xs text-slate-400 flex items-center justify-between">
              <span>โซน: <strong className="text-slate-300">{f.zone}</strong></span>
              <span>รอบตรวจ: <strong className="text-slate-300">{f.cycle_desc}</strong></span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
