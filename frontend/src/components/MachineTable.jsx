import React, { useState, useMemo } from "react";
import { 
  Search, 
  Filter, 
  Eye, 
  ClipboardCheck, 
  AlertCircle, 
  CheckCircle, 
  Clock, 
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight
} from "lucide-react";

export function MachineTable({
  machines,
  zones,
  selectedZone,
  onSelectZone,
  selectedStatus,
  onSelectStatus,
  searchQuery,
  onSearchChange,
  onOpenDrawer,
  onOpenCheckModal,
}) {
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 25;

  // Filtered list
  const filtered = useMemo(() => {
    return machines.filter((m) => {
      const matchZone = selectedZone === "ALL" || m.zone === selectedZone;
      const matchStatus = selectedStatus === "ALL" || m.status === selectedStatus;
      const matchSearch =
        !searchQuery ||
        m.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (m.group && m.group.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchZone && matchStatus && matchSearch;
    });
  }, [machines, selectedZone, selectedStatus, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage]);

  const getStatusBadge = (status) => {
    switch (status) {
      case "RUNNING":
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5"></span>
            ทำงานปกติ (RUNNING)
          </span>
        );
      case "PM_DUE":
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mr-1.5 animate-pulse"></span>
            ถึงรอบ PM (PM_DUE)
          </span>
        );
      case "IDLE":
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-500/10 text-slate-300 border border-slate-500/20">
            <span className="w-1.5 h-1.5 rounded-full bg-slate-400 mr-1.5"></span>
            สแตนด์บาย (IDLE)
          </span>
        );
      case "LINE_STOP":
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 mr-1.5 animate-ping"></span>
            หยุดสายการผลิต (STOP)
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-500/10 text-slate-400 border border-slate-500/20">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-4">
      {/* Filters and Controls */}
      <div className="bg-slate-900/80 border border-slate-800 p-4 rounded-xl space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="ค้นหาตามรหัสเครื่องจักร, ชื่อเครื่อง, หรือประเภท..."
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-9 pr-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder-slate-400 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Status Filter */}
          <div className="flex items-center space-x-2 overflow-x-auto pb-1 md:pb-0">
            <span className="text-xs text-slate-400 font-medium whitespace-nowrap flex items-center">
              <Filter className="w-3.5 h-3.5 mr-1" /> สถานะ:
            </span>
            {["ALL", "RUNNING", "PM_DUE", "IDLE"].map((st) => (
              <button
                key={st}
                onClick={() => {
                  onSelectStatus(st);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 text-xs rounded-lg font-medium transition cursor-pointer whitespace-nowrap ${
                  selectedStatus === st
                    ? "bg-blue-600 text-white"
                    : "bg-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-700"
                }`}
              >
                {st === "ALL" ? "ทั้งหมด" : st}
              </button>
            ))}
          </div>
        </div>

        {/* Zone Filter Chips */}
        <div className="flex items-center space-x-1.5 overflow-x-auto pt-2 border-t border-slate-800/80 scrollbar-none">
          <span className="text-xs text-slate-400 font-medium whitespace-nowrap mr-1">
            โซน ({zones.length}):
          </span>
          <button
            onClick={() => {
              onSelectZone("ALL");
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1 text-xs rounded-lg font-medium transition cursor-pointer whitespace-nowrap ${
              selectedZone === "ALL"
                ? "bg-slate-200 text-slate-900 font-semibold"
                : "bg-slate-800 text-slate-400 hover:text-slate-200"
            }`}
          >
            ทุกโซน (392)
          </button>
          {zones.map((z) => (
            <button
              key={z.code}
              onClick={() => {
                onSelectZone(z.code);
                setCurrentPage(1);
              }}
              className={`px-2.5 py-1 text-xs rounded-lg font-medium transition cursor-pointer whitespace-nowrap flex items-center space-x-1 ${
                selectedZone === z.code
                  ? "bg-blue-600 text-white font-semibold"
                  : "bg-slate-800 text-slate-400 hover:text-slate-200"
              }`}
            >
              <span>{z.icon || "⚙️"}</span>
              <span>{z.code}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Table Container */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden shadow-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-800/90 text-slate-300 border-b border-slate-700/80 text-xs font-semibold">
              <tr>
                <th className="py-3.5 px-4">รหัสเครื่องจักร</th>
                <th className="py-3.5 px-4">ชื่อเครื่องจักร</th>
                <th className="py-3.5 px-4">โซน</th>
                <th className="py-3.5 px-4">กลุ่มงาน</th>
                <th className="py-3.5 px-4">สถานะการทำงาน</th>
                <th className="py-3.5 px-4">ตรวจเช็คล่าสุด</th>
                <th className="py-3.5 px-4 text-right">การจัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-300">
              {currentItems.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-12 text-slate-400">
                    ไม่พบเครื่องจักรที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              ) : (
                currentItems.map((m) => (
                  <tr key={m.code} className="hover:bg-slate-800/40 transition">
                    <td className="py-3 px-4 font-mono font-medium text-blue-400 whitespace-nowrap">
                      {m.code}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-100 max-w-xs truncate">
                      {m.name}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded text-xs bg-slate-800 border border-slate-700 text-slate-300">
                        {m.zone}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                      {m.group || "-"}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {getStatusBadge(m.status)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 whitespace-nowrap">
                      {m.last_inspected_at
                        ? new Date(m.last_inspected_at).toLocaleDateString("th-TH")
                        : "ยังไม่เคยตรวจ"}
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => onOpenCheckModal(m)}
                        title="บันทึกผลการตรวจประจำวัน"
                        className="px-2.5 py-1 rounded bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/30 text-xs font-medium transition cursor-pointer inline-flex items-center space-x-1"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>ตรวจ</span>
                      </button>
                      <button
                        onClick={() => onOpenDrawer(m)}
                        title="ดูรายละเอียดและประวัติ"
                        className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-100 border border-slate-700 text-xs transition cursor-pointer inline-flex items-center"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="bg-slate-800/60 border-t border-slate-800 px-4 py-3 flex items-center justify-between text-xs text-slate-400">
          <div>
            แสดง {(currentPage - 1) * pageSize + 1} -{" "}
            {Math.min(currentPage * pageSize, filtered.length)} จากทั้งหมด{" "}
            <span className="font-semibold text-slate-200">{filtered.length}</span> เครื่อง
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
