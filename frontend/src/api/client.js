const API_BASE = "/api";

async function request(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;
  const headers = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  try {
    const res = await fetch(url, { ...options, headers });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || `HTTP ${res.status}: ${res.statusText}`);
    }
    return await res.json();
  } catch (err) {
    console.error(`API Error on ${endpoint}:`, err);
    throw err;
  }
}

export const api = {
  getHealth: () => request("/health"),
  getKpi: () => request("/kpi"),
  getZones: () => request("/zones"),

  getMachines: ({ zone = "ALL", status = "ALL", search = "" } = {}) => {
    const params = new URLSearchParams();
    if (zone && zone !== "ALL") params.append("zone", zone);
    if (status && status !== "ALL") params.append("status_filter", status);
    if (search) params.append("search", search);
    return request(`/machines?${params.toString()}`);
  },

  getMachine: (code) => request(`/machines/${encodeURIComponent(code)}`),

  updateMachineStatus: (code, status, notes) =>
    request(`/machines/${encodeURIComponent(code)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, notes }),
    }),

  getSpares: ({ zone = "ALL", search = "", lowStock = false } = {}) => {
    const params = new URLSearchParams();
    if (zone && zone !== "ALL") params.append("zone", zone);
    if (search) params.append("search", search);
    if (lowStock) params.append("low_stock", "true");
    return request(`/spares?${params.toString()}`);
  },

  issueSpare: (id, qty = 1) =>
    request(`/spares/${id}/issue`, {
      method: "POST",
      body: JSON.stringify({ qty }),
    }),

  replenishSpare: (id, qty = 1) =>
    request(`/spares/${id}/replenish`, {
      method: "POST",
      body: JSON.stringify({ qty }),
    }),

  getFixtures: (zone = "ALL") => {
    const params = new URLSearchParams();
    if (zone && zone !== "ALL") params.append("zone", zone);
    return request(`/fixtures?${params.toString()}`);
  },

  getDailyChecks: (machineCode = null, limit = 50) => {
    const params = new URLSearchParams();
    if (machineCode) params.append("machine_code", machineCode);
    params.append("limit", limit.toString());
    return request(`/checks?${params.toString()}`);
  },

  createDailyCheck: (checkData) =>
    request("/checks", {
      method: "POST",
      body: JSON.stringify(checkData),
    }),
};
