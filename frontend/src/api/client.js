import initialMachines from "../data/machines.json";
import initialSpares from "../data/spares.json";
import initialZones from "../data/zones.json";

const initialFixtures = [
  { code: "FIX-AUTO-01", name: "Jig Carrier Pallet 1", zone: "AUTOMATION", cycle_desc: "Monthly PM", status: "ACTIVE" },
  { code: "FIX-AUTO-02", name: "Jig Carrier Pallet 2", zone: "AUTOMATION", cycle_desc: "Monthly PM", status: "ACTIVE" },
  { code: "FIX-SMT-01", name: "Feeder Calibration Block", zone: "SMT", cycle_desc: "Monthly PM", status: "ACTIVE" },
  { code: "FIX-SMT-02", name: "Solder Paste Stencil Jig", zone: "SMT", cycle_desc: "Bi-weekly PM", status: "ACTIVE" },
  { code: "FIX-ROBOT-01", name: "Soldering Tip Alignment Jig", zone: "ROBOT", cycle_desc: "Weekly PM", status: "ACTIVE" },
  { code: "FIX-COB-01", name: "Bonding Chuck Vacuum Plate", zone: "COB", cycle_desc: "Monthly PM", status: "ACTIVE" },
  { code: "FIX-FCT-01", name: "ICT/FCT Bed-of-Nails Probe Jig", zone: "FCT", cycle_desc: "Monthly PM", status: "ACTIVE" },
];

const STORAGE_KEYS = {
  MACHINES: "fmt_machines_v2",
  SPARES: "fmt_spares_v2",
  ZONES: "fmt_zones_v2",
  CHECKS: "fmt_checks_v2",
  FIXTURES: "fmt_fixtures_v2",
  IS_PAGES: "fmt_is_pages",
};

// Check if running on GitHub Pages (or static host without backend API)
const isGitHubPages =
  typeof window !== "undefined" &&
  (window.location.hostname.endsWith("github.io") ||
    window.location.protocol === "file:" ||
    window.location.port === "4173" ||
    window.location.port === "5173");

class LocalStorageEngine {
  constructor() {
    this.init();
  }

  init() {
    if (typeof window === "undefined") return;

    if (!localStorage.getItem(STORAGE_KEYS.MACHINES)) {
      localStorage.setItem(STORAGE_KEYS.MACHINES, JSON.stringify(initialMachines));
    }
    if (!localStorage.getItem(STORAGE_KEYS.SPARES)) {
      localStorage.setItem(STORAGE_KEYS.SPARES, JSON.stringify(initialSpares));
    }
    if (!localStorage.getItem(STORAGE_KEYS.ZONES)) {
      localStorage.setItem(STORAGE_KEYS.ZONES, JSON.stringify(initialZones));
    }
    if (!localStorage.getItem(STORAGE_KEYS.FIXTURES)) {
      localStorage.setItem(STORAGE_KEYS.FIXTURES, JSON.stringify(initialFixtures));
    }
    if (!localStorage.getItem(STORAGE_KEYS.CHECKS)) {
      localStorage.setItem(STORAGE_KEYS.CHECKS, JSON.stringify([]));
    }
  }

  getMachines() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.MACHINES) || "[]");
    } catch {
      return initialMachines;
    }
  }

  saveMachines(data) {
    localStorage.setItem(STORAGE_KEYS.MACHINES, JSON.stringify(data));
  }

  getSpares() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.SPARES) || "[]");
    } catch {
      return initialSpares;
    }
  }

  saveSpares(data) {
    localStorage.setItem(STORAGE_KEYS.SPARES, JSON.stringify(data));
  }

  getZones() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.ZONES) || "[]");
    } catch {
      return initialZones;
    }
  }

  getFixtures() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.FIXTURES) || "[]");
    } catch {
      return initialFixtures;
    }
  }

  getChecks() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEYS.CHECKS) || "[]");
    } catch {
      return [];
    }
  }

  saveChecks(data) {
    localStorage.setItem(STORAGE_KEYS.CHECKS, JSON.stringify(data));
  }

  resetAll() {
    localStorage.setItem(STORAGE_KEYS.MACHINES, JSON.stringify(initialMachines));
    localStorage.setItem(STORAGE_KEYS.SPARES, JSON.stringify(initialSpares));
    localStorage.setItem(STORAGE_KEYS.ZONES, JSON.stringify(initialZones));
    localStorage.setItem(STORAGE_KEYS.FIXTURES, JSON.stringify(initialFixtures));
    localStorage.setItem(STORAGE_KEYS.CHECKS, JSON.stringify([]));
  }
}

const localStore = new LocalStorageEngine();
let useLocalMode = isGitHubPages;

async function request(endpoint, options = {}) {
  // If explicitly in GitHub Pages or previous check failed, avoid broken fetch
  if (useLocalMode && !window.__FORCE_BACKEND) {
    throw new Error("USE_LOCAL_FALLBACK");
  }

  const url = `/api${endpoint}`;
  const headers = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  const res = await fetch(url, { ...options, headers });
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.detail || `HTTP ${res.status}: ${res.statusText}`);
  }
  return await res.json();
}

export const api = {
  getMode: () => (useLocalMode ? "github_pages" : "cloud_backend"),

  getHealth: async () => {
    try {
      const data = await request("/health");
      useLocalMode = false;
      return { ...data, mode: "cloud_backend" };
    } catch {
      useLocalMode = true;
      const mcs = localStore.getMachines();
      const sps = localStore.getSpares();
      const zns = localStore.getZones();
      return {
        status: "ok",
        version: "2.0.0-github-pages",
        database: "browser_localstorage",
        mode: "github_pages",
        total_machines: mcs.length,
        total_zones: zns.length,
        total_spares: sps.length,
      };
    }
  },

  getKpi: async () => {
    try {
      return await request("/kpi");
    } catch {
      const mcs = localStore.getMachines();
      const sps = localStore.getSpares();
      const fxs = localStore.getFixtures();
      const checks = localStore.getChecks();
      const todayStr = new Date().toISOString().slice(0, 10);

      return {
        total_machines: mcs.length,
        running_machines: mcs.filter((m) => m.status === "RUNNING").length,
        idle_machines: mcs.filter((m) => m.status === "IDLE").length,
        pm_due_machines: mcs.filter((m) => m.status === "PM_DUE").length,
        total_spares: sps.length,
        low_stock_spares: sps.filter((s) => s.qty <= (s.min_qty || 1)).length,
        total_fixtures: fxs.length,
        checks_today: checks.filter((c) => c.date === todayStr).length,
      };
    }
  },

  getZones: async () => {
    try {
      return await request("/zones");
    } catch {
      return localStore.getZones();
    }
  },

  getMachines: async ({ zone = "ALL", status = "ALL", search = "" } = {}) => {
    try {
      const params = new URLSearchParams();
      if (zone && zone !== "ALL") params.append("zone", zone);
      if (status && status !== "ALL") params.append("status_filter", status);
      if (search) params.append("search", search);
      return await request(`/machines?${params.toString()}`);
    } catch {
      let list = localStore.getMachines();
      if (zone && zone !== "ALL") list = list.filter((m) => m.zone === zone);
      if (status && status !== "ALL") list = list.filter((m) => m.status === status);
      if (search) {
        const s = search.toLowerCase();
        list = list.filter(
          (m) =>
            m.code.toLowerCase().includes(s) ||
            m.name.toLowerCase().includes(s) ||
            (m.group && m.group.toLowerCase().includes(s))
        );
      }
      return list;
    }
  },

  getMachine: async (code) => {
    try {
      return await request(`/machines/${encodeURIComponent(code)}`);
    } catch {
      const m = localStore.getMachines().find((x) => x.code === code);
      if (!m) throw new Error("Machine not found");
      return m;
    }
  },

  updateMachineStatus: async (code, status, notes) => {
    try {
      return await request(`/machines/${encodeURIComponent(code)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status, notes }),
      });
    } catch {
      const mcs = localStore.getMachines();
      const idx = mcs.findIndex((x) => x.code === code);
      if (idx === -1) throw new Error("Machine not found");
      mcs[idx].status = status;
      if (notes !== undefined) mcs[idx].notes = notes;
      localStore.saveMachines(mcs);
      return mcs[idx];
    }
  },

  getSpares: async ({ zone = "ALL", search = "", lowStock = false } = {}) => {
    try {
      const params = new URLSearchParams();
      if (zone && zone !== "ALL") params.append("zone", zone);
      if (search) params.append("search", search);
      if (lowStock) params.append("low_stock", "true");
      return await request(`/spares?${params.toString()}`);
    } catch {
      let list = localStore.getSpares();
      if (zone && zone !== "ALL") list = list.filter((s) => s.zone === zone);
      if (lowStock) list = list.filter((s) => s.qty <= (s.min_qty || 1));
      if (search) {
        const s = search.toLowerCase();
        list = list.filter(
          (p) =>
            p.name.toLowerCase().includes(s) ||
            (p.code && p.code.toLowerCase().includes(s)) ||
            (p.location && p.location.toLowerCase().includes(s))
        );
      }
      return list;
    }
  },

  issueSpare: async (id, qty = 1) => {
    try {
      return await request(`/spares/${id}/issue`, {
        method: "POST",
        body: JSON.stringify({ qty }),
      });
    } catch {
      const sps = localStore.getSpares();
      const part = sps.find((s) => s.id === id);
      if (!part) throw new Error("Part not found");
      if (part.qty < qty) throw new Error("Insufficient stock (สต็อกไม่พอ)");
      part.qty -= qty;
      localStore.saveSpares(sps);
      return part;
    }
  },

  replenishSpare: async (id, qty = 1) => {
    try {
      return await request(`/spares/${id}/replenish`, {
        method: "POST",
        body: JSON.stringify({ qty }),
      });
    } catch {
      const sps = localStore.getSpares();
      const part = sps.find((s) => s.id === id);
      if (!part) throw new Error("Part not found");
      part.qty += qty;
      localStore.saveSpares(sps);
      return part;
    }
  },

  getFixtures: async (zone = "ALL") => {
    try {
      const params = new URLSearchParams();
      if (zone && zone !== "ALL") params.append("zone", zone);
      return await request(`/fixtures?${params.toString()}`);
    } catch {
      let list = localStore.getFixtures();
      if (zone && zone !== "ALL") list = list.filter((f) => f.zone === zone);
      return list;
    }
  },

  getDailyChecks: async (machineCode = null, limit = 50) => {
    try {
      const params = new URLSearchParams();
      if (machineCode) params.append("machine_code", machineCode);
      params.append("limit", limit.toString());
      return await request(`/checks?${params.toString()}`);
    } catch {
      let list = localStore.getChecks();
      if (machineCode) list = list.filter((c) => c.machine_code === machineCode);
      return list.slice(0, limit);
    }
  },

  createDailyCheck: async (checkData) => {
    try {
      return await request("/checks", {
        method: "POST",
        body: JSON.stringify(checkData),
      });
    } catch {
      const mcs = localStore.getMachines();
      const mc = mcs.find((m) => m.code === checkData.machine_code);
      if (!mc) throw new Error("Machine not found");

      const checks = localStore.getChecks();
      const newCheck = {
        id: Date.now(),
        machine_code: checkData.machine_code,
        zone: mc.zone,
        date: checkData.date,
        shift: checkData.shift,
        inspector: checkData.inspector,
        score_items_json: JSON.stringify(checkData.scores),
        status: checkData.status,
        created_at: new Date().toISOString(),
      };

      checks.unshift(newCheck);
      localStore.saveChecks(checks);

      // Update machine
      mc.last_inspected_at = new Date().toISOString();
      mc.status = checkData.status === "PASS" ? "RUNNING" : "PM_DUE";
      localStore.saveMachines(mcs);

      return newCheck;
    }
  },

  resetFactoryData: () => {
    localStore.resetAll();
  },
};
