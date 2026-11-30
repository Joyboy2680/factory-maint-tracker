import React, { useState, useEffect, useCallback } from "react";
import { api } from "./api/client";
import { Navbar } from "./components/Navbar";
import { KpiBar } from "./components/KpiBar";
import { MachineTable } from "./components/MachineTable";
import { MachineDrawer } from "./components/MachineDrawer";
import { DailyCheckModal } from "./components/DailyCheckModal";
import { SpareInventory } from "./components/SpareInventory";
import { FixtureList } from "./components/FixtureList";
import { CheckHistory } from "./components/CheckHistory";
import { QrCode, Search, ClipboardCheck, CheckCircle2, AlertCircle } from "lucide-react";

export function App() {
  const [activeTab, setActiveTab] = useState("machines");
  const [loading, setLoading] = useState(false);
  const [health, setHealth] = useState(null);
  const [kpi, setKpi] = useState(null);
  const [zones, setZones] = useState([]);
  const [machines, setMachines] = useState([]);
  const [spares, setSpares] = useState([]);
  const [fixtures, setFixtures] = useState([]);
  const [checks, setChecks] = useState([]);

  // Filters for machines
  const [selectedZone, setSelectedZone] = useState("ALL");
  const [selectedStatus, setSelectedStatus] = useState("ALL");
  const [machineSearch, setMachineSearch] = useState("");

  // Inspection tab quick picker
  const [quickSearch, setQuickSearch] = useState("");

  // Modals & Drawers
  const [drawerMachine, setDrawerMachine] = useState(null);
  const [checkModalMachine, setCheckModalMachine] = useState(null);

  // Toast notification
  const [toast, setToast] = useState(null);

  const showToast = (message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [hData, kData, zData, mData, sData, fData, cData] = await Promise.all([
        api.getHealth().catch(() => null),
        api.getKpi().catch(() => null),
        api.getZones().catch(() => []),
        api.getMachines().catch(() => []),
        api.getSpares().catch(() => []),
        api.getFixtures().catch(() => []),
        api.getDailyChecks(null, 50).catch(() => []),
      ]);

      if (hData) setHealth(hData);
      if (kData) setKpi(kData);
      if (zData) setZones(zData);
      if (mData) setMachines(mData);
      if (sData) setSpares(sData);
      if (fData) setFixtures(fData);
      if (cData) setChecks(cData);
    } catch (err) {
      console.error("Failed to load data:", err);
      showToast("เชื่อมต่อข้อมูลไม่สำเร็จ กรุณากดรีเฟรชอีกครั้ง", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Quick actions
  const handleIssueSpare = async (id) => {
    try {
      await api.issueSpare(id, 1);
      showToast("เบิกอะไหล่เรียบร้อยแล้ว (-1)", "success");
      const updatedSpares = await api.getSpares();
      setSpares(updatedSpares);
      const newKpi = await api.getKpi();
      setKpi(newKpi);
    } catch (err) {
      showToast(err.message || "เกิดข้อผิดพลาดในการเบิกอะไหล่", "error");
    }
  };

  const handleReplenishSpare = async (id) => {
    try {
      await api.replenishSpare(id, 1);
      showToast("รับเข้าอะไหล่เรียบร้อยแล้ว (+1)", "success");
      const updatedSpares = await api.getSpares();
      setSpares(updatedSpares);
      const newKpi = await api.getKpi();
      setKpi(newKpi);
    } catch (err) {
      showToast(err.message || "เกิดข้อผิดพลาดในการรับเข้าอะไหล่", "error");
    }
  };

  const handleFilterPmDue = () => {
    setSelectedStatus("PM_DUE");
    setActiveTab("machines");
  };

  const handleFilterLowStock = () => {
    setActiveTab("spares");
  };

  // Quick search candidates for Inspection tab
  const quickCandidates = machines
    .filter(
      (m) =>
        quickSearch.trim() &&
        (m.code.toLowerCase().includes(quickSearch.toLowerCase()) ||
          m.name.toLowerCase().includes(quickSearch.toLowerCase()))
    )
    .slice(0, 8);

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100 flex flex-col font-sans selection:bg-blue-600 selection:text-white">
      {/* Top Navbar */}
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onRefresh={loadAll}
        loading={loading}
        health={health}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 animate-bounce">
          <div
            className={`px-4 py-3 rounded-xl border shadow-2xl flex items-center space-x-2 text-sm font-medium ${
              toast.type === "success"
                ? "bg-emerald-950/90 border-emerald-500/50 text-emerald-200"
                : "bg-rose-950/90 border-rose-500/50 text-rose-200"
            }`}
          >
            {toast.type === "success" ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-400" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* KPI Summary Header */}
        <KpiBar
          kpi={kpi}
          onFilterPmDue={handleFilterPmDue}
          onFilterLowStock={handleFilterLowStock}
        />

        {/* Tab Content */}
        {activeTab === "machines" && (
          <MachineTable
            machines={machines}
            zones={zones}
            selectedZone={selectedZone}
            onSelectZone={setSelectedZone}
            selectedStatus={selectedStatus}
            onSelectStatus={setSelectedStatus}
            searchQuery={machineSearch}
            onSearchChange={setMachineSearch}
            onOpenDrawer={(m) => setDrawerMachine(m)}
            onOpenCheckModal={(m) => setCheckModalMachine(m)}
          />
        )}

        {activeTab === "inspection" && (
          <div className="space-y-6">
            <div className="bg-gradient-to-r from-blue-900/30 to-indigo-900/30 border border-blue-500/30 rounded-2xl p-6 shadow-xl">
              <div className="max-w-2xl">
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30 mb-2">
                  <QrCode className="w-3.5 h-3.5 mr-1.5" />
                  Smart Check-in & TPM Inspection
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-white mb-2">
                  บันทึกการตรวจเช็คสภาพเครื่องจักรประจำวัน
                </h2>
                <p className="text-sm text-slate-300 mb-5">
                  เลือกเครื่องจักรที่ต้องการบันทึกการตรวจสภาพด้วยการพิมพ์รหัสเครื่อง หรือสแกน QR หน้าเครื่องจักรเพื่อเริ่มประเมินตามมาตรฐาน 5 ข้อ
                </p>

                {/* Quick Search */}
                <div className="relative">
                  <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="พิมพ์รหัสเครื่องจักร เช่น FL1-M01, SMT-05, ROBOT-01..."
                    value={quickSearch}
                    onChange={(e) => setQuickSearch(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-slate-900/90 border border-slate-700 rounded-xl text-sm text-slate-100 placeholder-slate-400 focus:outline-none focus:border-blue-500 shadow-inner"
                  />
                </div>

                {/* Candidate list */}
                {quickCandidates.length > 0 && (
                  <div className="mt-2 bg-slate-900 border border-slate-700 rounded-xl overflow-hidden shadow-2xl divide-y divide-slate-800">
                    {quickCandidates.map((cand) => (
                      <div
                        key={cand.code}
                        onClick={() => {
                          setCheckModalMachine(cand);
                          setQuickSearch("");
                        }}
                        className="p-3 hover:bg-slate-800 flex items-center justify-between cursor-pointer transition"
                      >
                        <div>
                          <span className="font-mono font-bold text-blue-400 text-sm">
                            {cand.code}
                          </span>
                          <span className="text-slate-300 text-sm ml-2">{cand.name}</span>
                          <span className="text-xs text-slate-400 ml-2">({cand.zone})</span>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold">
                          เริ่มตรวจ
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick check table from recent machines */}
            <div>
              <h3 className="text-sm font-bold text-slate-300 mb-3 flex items-center space-x-2">
                <ClipboardCheck className="w-4 h-4 text-blue-400" />
                <span>เลือกจากรายการเครื่องจักร 392 เครื่อง</span>
              </h3>
              <MachineTable
                machines={machines}
                zones={zones}
                selectedZone={selectedZone}
                onSelectZone={setSelectedZone}
                selectedStatus={selectedStatus}
                onSelectStatus={setSelectedStatus}
                searchQuery={machineSearch}
                onSearchChange={setMachineSearch}
                onOpenDrawer={(m) => setDrawerMachine(m)}
                onOpenCheckModal={(m) => setCheckModalMachine(m)}
              />
            </div>
          </div>
        )}

        {activeTab === "spares" && (
          <SpareInventory
            spares={spares}
            onIssue={handleIssueSpare}
            onReplenish={handleReplenishSpare}
          />
        )}

        {activeTab === "fixtures" && <FixtureList fixtures={fixtures} />}

        {activeTab === "history" && <CheckHistory checks={checks} />}
      </main>

      {/* Machine Side Drawer */}
      <MachineDrawer
        machine={drawerMachine}
        isOpen={!!drawerMachine}
        onClose={() => setDrawerMachine(null)}
        api={api}
        onMachineUpdated={() => {
          loadAll();
          showToast("อัปเดตข้อมูลเครื่องจักรเรียบร้อยแล้ว", "success");
        }}
      />

      {/* Daily Check Modal */}
      <DailyCheckModal
        machine={checkModalMachine}
        isOpen={!!checkModalMachine}
        onClose={() => setCheckModalMachine(null)}
        api={api}
        onSuccess={() => {
          loadAll();
          showToast("บันทึกผลการตรวจเช็คประจำวันสำเร็จแล้ว", "success");
        }}
      />

      {/* Footer */}
      <footer className="border-t border-slate-800/80 bg-slate-900/40 py-6 mt-12 text-center text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            Smart Factory Maintenance Tracker v2.0 • Standalone Self-Contained Edition
          </div>
          <div className="flex items-center space-x-3 text-slate-400">
            <span>เครื่องจักร {machines.length} รายการ</span>
            <span>•</span>
            <span>โซน {zones.length} แผนก</span>
            <span>•</span>
            <span>อะไหล่ {spares.length} ชนิด</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
