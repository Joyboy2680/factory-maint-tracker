import React from "react";
import { 
  Cpu, 
  ClipboardCheck, 
  Package, 
  Wrench, 
  History, 
  RotateCw, 
  CheckCircle2, 
  Database,
  Cloud
} from "lucide-react";

export function Navbar({ activeTab, onTabChange, onRefresh, loading, health }) {
  const tabs = [
    { id: "machines", label: "รายการเครื่องจักร", icon: Cpu, count: health?.total_machines },
    { id: "inspection", label: "ตรวจเช็คประจำวัน", icon: ClipboardCheck },
    { id: "spares", label: "คลังอะไหล่สำรอง", icon: Package, count: health?.total_spares },
    { id: "fixtures", label: "ฟิกซ์เจอร์ & อุปกรณ์", icon: Wrench },
    { id: "history", label: "ประวัติการตรวจเช็ค", icon: History },
  ];

  return (
    <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand */}
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-blue-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-blue-500/20 text-white font-bold text-lg">
              ⚙️
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-bold text-slate-100 text-base sm:text-lg tracking-tight">
                  SMART FACTORY MAINT
                </span>
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20">
                  v2.0 Standalone
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">
                ระบบติดตามและบริหารงานซ่อมบำรุง 392 เครื่อง 13 โซน
              </p>
            </div>
          </div>

          {/* Right Status & Refresh */}
          <div className="flex items-center space-x-3">
            {health?.mode === "github_pages" ? (
              <div className="hidden md:flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-cyan-500/30 text-xs text-slate-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <Cloud className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-cyan-200 font-medium">GitHub Pages</span>
                <span className="text-slate-600">|</span>
                <Database className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300 font-mono">Browser DB</span>
              </div>
            ) : (
              <div className="hidden md:flex items-center space-x-2 px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700/60 text-xs text-slate-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <Database className="w-3.5 h-3.5 text-slate-400 ml-1" />
                <span>SQLite WAL</span>
                <span className="text-slate-600">|</span>
                <Cloud className="w-3.5 h-3.5 text-cyan-400" />
                <span className="text-cyan-300">Cloud Ready</span>
              </div>
            )}

            <button
              onClick={onRefresh}
              disabled={loading}
              title="รีเฟรชข้อมูล"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition flex items-center justify-center disabled:opacity-50"
            >
              <RotateCw className={`w-4 h-4 ${loading ? "animate-spin text-blue-400" : ""}`} />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex space-x-1 sm:space-x-2 overflow-x-auto py-2 scrollbar-none border-t border-slate-800/60">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                className={`flex items-center space-x-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition whitespace-nowrap cursor-pointer ${
                  isActive
                    ? "bg-blue-600 text-white shadow-md shadow-blue-600/30 font-semibold"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? "text-white" : "text-slate-400"}`} />
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span
                    className={`ml-1 px-1.5 py-0.2 rounded-full text-[10px] ${
                      isActive ? "bg-blue-800/80 text-blue-100" : "bg-slate-800 text-slate-400 border border-slate-700"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
