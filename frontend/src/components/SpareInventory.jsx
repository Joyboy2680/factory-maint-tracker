import React, { useState, useMemo } from "react";
import { 
  Package, 
  Search, 
  AlertTriangle, 
  Plus, 
  Minus, 
  Layers, 
  CheckCircle2, 
  ChevronLeft, 
  ChevronRight,
  Filter
} from "lucide-react";

export function SpareInventory({ spares, onIssue, onReplenish, initialLowStock = false }) {
  const [search, setSearch] = useState("");
  const [zoneFilter, setZoneFilter] = useState("ALL");
  const [onlyLowStock, setOnlyLowStock] = useState(initialLowStock);
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 20;

  // Extract unique zones from spares
  const uniqueZones = useMemo(() => {
    const set = new Set(spares.map((s) => s.zone).filter(Boolean));
    return ["ALL", ...Array.from(set)];
  }, [spares]);

  const filtered = useMemo(() => {
    return spares.filter((s) => {
      const matchZone = zoneFilter === "ALL" || s.zone === zoneFilter;
      const matchLowStock = !onlyLowStock || s.qty <= s.min_qty;
      const matchSearch =
        !search ||
        s.name.toLowerCase().includes(search.toLowerCase()) ||
        (s.code && s.code.toLowerCase().includes(search.toLowerCase())) ||
        (s.location && s.location.toLowerCase().includes(search.toLowerCase()));
      return matchZone && matchLowStock && matchSearch;
    });
  }, [spares, zoneFilter, onlyLowStock, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage]);

  return (
    <div className="space-y-4">
      {/* Header and Filter Bar */}
      <div className="bg-slate-900/80 border border-slate-800 p-4 rounded-xl space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="ค้นหาชื่ออะไหล่, รหัสอะไหล่, ตำแหน่งจัดเก็บ..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-9 pr-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Quick Filter Buttons */}
          <div className="flex items-center space-x-2">
            <button
              onClick={() => {
                setOnlyLowStock(!onlyLowStock);
                setCurrentPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition cursor-pointer ${
                onlyLowStock
                  ? "bg-rose-600 text-white shadow-lg shadow-rose-600/30"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>แสดงเฉพาะสต็อกต่ำ</span>
            </button>
          </div>
        </div>

        {/* Zone Selector Chips */}
        <div className="flex items-center space-x-1.5 overflow-x-auto pt-2 border-t border-slate-800/80 scrollbar-none">
          <span className="text-xs text-slate-400 font-medium whitespace-nowrap mr-1">
            แผนก/โซน:
          </span>
          {uniqueZones.map((z) => (
            <button
              key={z}
              onClick={() => {
                setZoneFilter(z);
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 text-xs rounded-lg font-medium transition cursor-pointer whitespace-nowrap ${
                zoneFilter === z
                  ? "bg-blue-600 text-white font-semibold"
                  : "bg-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              {z === "ALL" ? "ทุกแผนก" : z}
            </button>
          ))}
        </div>
      </div>

      {/* Spares Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-800/90 text-slate-300 border-b border-slate-700/80 text-xs font-semibold">
              <tr>
                <th className="py-3.5 px-4">ชื่ออะไหล่ / สเปก</th>
                <th className="py-3.5 px-4">รหัสอะไหล่</th>
                <th className="py-3.5 px-4">โซนใช้งาน</th>
                <th className="py-3.5 px-4">ตำแหน่งจัดเก็บ</th>
                <th className="py-3.5 px-4 text-center">คงเหลือ / ขั้นต่ำ</th>
                <th className="py-3.5 px-4 text-center">สถานะสต็อก</th>
                <th className="py-3.5 px-4 text-right">เบิก / เติมอะไหล่</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-300">
              {currentItems.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-12 text-slate-400">
                    ไม่พบรายการอะไหล่ตามเงื่อนไข
                  </td>
                </tr>
              ) : (
                currentItems.map((s) => {
                  const isLow = s.qty <= s.min_qty;
                  return (
                    <tr key={s.id} className="hover:bg-slate-800/40 transition">
                      <td className="py-3 px-4 font-medium text-slate-100 max-w-xs">
                        <div className="truncate font-semibold">{s.name}</div>
                        {s.group && <div className="text-[11px] text-slate-400">{s.group}</div>}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-blue-400 whitespace-nowrap">
                        {s.code || "-"}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded text-xs bg-slate-800 border border-slate-700 text-slate-300">
                          {s.zone || "ALL"}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                        {s.location || "-"}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span className={`font-mono font-bold text-sm ${isLow ? "text-rose-400" : "text-emerald-400"}`}>
                          {s.qty}
                        </span>
                        <span className="text-slate-500 mx-1">/</span>
                        <span className="font-mono text-xs text-slate-400">{s.min_qty}</span>
                        <span className="text-xs text-slate-400 ml-1">{s.unit || "ชิ้น"}</span>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {isLow ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                            สต็อกต่ำ (LOW)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            เพียงพอ (OK)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right space-x-1 whitespace-nowrap">
                        <button
                          onClick={() => onIssue(s.id)}
                          disabled={s.qty <= 0}
                          title="เบิกใช้งาน (-1)"
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer inline-flex items-center space-x-1"
                        >
                          <Minus className="w-3 h-3 text-rose-400" />
                          <span>เบิก</span>
                        </button>
                        <button
                          onClick={() => onReplenish(s.id)}
                          title="รับเข้าสต็อก (+1)"
                          className="px-2 py-1 rounded bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-medium cursor-pointer inline-flex items-center space-x-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>รับเข้า</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="bg-slate-800/60 border-t border-slate-800 px-4 py-3 flex items-center justify-between text-xs text-slate-400">
          <div>
            แสดง {(currentPage - 1) * pageSize + 1} -{" "}
            {Math.min(currentPage * pageSize, filtered.length)} จากทั้งหมด{" "}
            <span className="font-semibold text-slate-200">{filtered.length}</span> รายการ
          </div>
          <div className="flex items-center space-x-1">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-1.5 rounded bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-700 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 py-1 font-mono text-slate-200">
              {currentPage} / {totalPages}
            </span>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="p-1.5 rounded bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-700 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
