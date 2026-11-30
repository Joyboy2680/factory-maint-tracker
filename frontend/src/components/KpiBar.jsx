import React from "react";
import { 
  Activity, 
  CheckCircle2, 
  AlertTriangle, 
  AlertCircle, 
  ClipboardCheck, 
  Layers 
} from "lucide-react";

export function KpiBar({ kpi, onFilterPmDue, onFilterLowStock }) {
  if (!kpi) return null;

  const cards = [
    {
      title: "เครื่องจักรในสายการผลิต",
      value: kpi.total_machines,
      sub: "13 โซนการผลิต",
      icon: Layers,
      color: "from-blue-500/20 to-blue-600/10",
      textColor: "text-blue-400",
      borderColor: "border-blue-500/30",
    },
    {
      title: "สถานะปกติ (Running)",
      value: kpi.running_machines,
      sub: `ว่างงาน ${kpi.idle_machines} เครื่อง`,
      icon: Activity,
      color: "from-emerald-500/20 to-emerald-600/10",
      textColor: "text-emerald-400",
      borderColor: "border-emerald-500/30",
    },
    {
      title: "ถึงกำหนด PM / ซ่อมบำรุง",
      value: kpi.pm_due_machines,
      sub: "ต้องตรวจเช็คเร่งด่วน",
      icon: AlertTriangle,
      color: "from-amber-500/20 to-amber-600/10",
      textColor: "text-amber-400",
      borderColor: "border-amber-500/30",
      onClick: onFilterPmDue,
      clickable: true,
    },
    {
      title: "อะไหล่สำรองในคลัง",
      value: kpi.total_spares,
      sub: `${kpi.total_fixtures || 0} ฟิกซ์เจอร์`,
      icon: Layers,
      color: "from-indigo-500/20 to-indigo-600/10",
      textColor: "text-indigo-400",
      borderColor: "border-indigo-500/30",
    },
    {
      title: "อะไหล่ใกล้หมด (Low Stock)",
      value: kpi.low_stock_spares,
      sub: "ต่ำกว่าเกณฑ์ขั้นต่ำ",
      icon: AlertCircle,
      color: "from-rose-500/20 to-rose-600/10",
      textColor: "text-rose-400",
      borderColor: "border-rose-500/30",
      onClick: onFilterLowStock,
      clickable: true,
    },
    {
      title: "ตรวจเช็คประจำวันวันนี้",
      value: kpi.checks_today,
      sub: "รายการบันทึกผล",
      icon: ClipboardCheck,
      color: "from-cyan-500/20 to-cyan-600/10",
      textColor: "text-cyan-400",
      borderColor: "border-cyan-500/30",
    },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4 my-6">
      {cards.map((card, idx) => {
        const Icon = card.icon;
        return (
          <div
            key={idx}
            onClick={card.onClick}
            className={`p-4 rounded-xl border bg-slate-900/60 backdrop-blur-sm transition ${
              card.borderColor
            } ${card.clickable ? "cursor-pointer hover:scale-[1.02] hover:bg-slate-800/80" : ""}`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] sm:text-xs text-slate-400 font-medium line-clamp-1">
                {card.title}
              </span>
              <div className={`p-1.5 rounded-lg bg-slate-800 border border-slate-700/50 ${card.textColor}`}>
                <Icon className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl sm:text-2xl font-bold font-mono text-slate-100">
              {card.value.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400 mt-1 line-clamp-1">
              {card.sub}
            </div>
          </div>
        );
      })}
    </div>
  );
}
