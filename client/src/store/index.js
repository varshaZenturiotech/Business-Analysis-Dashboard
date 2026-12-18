import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getQuiet, post, setUnauthorizedHandler } from "../lib/api.js";

// Global dashboard state: selected product, test-data exclusion, theme, mobile sidebar
export const useApp = create(persist((set) => ({
  selectedProduct: "",
  excludeTestData: true,
  enabledRules: null, // rule ids; null until /config loads (then rule defaults)
  theme: "light",
  sidebarOpen: false,
  configVersion: 0, // bump to make /config reload (e.g. after uploading a dataset)
  bumpConfig: () => set((s) => ({ configVersion: s.configVersion + 1 })),
  setProduct: (id) => set({ selectedProduct: id }),
  setExcludeTestData: (v) => set({ excludeTestData: v }),
  setEnabledRules: (ids) => set({ enabledRules: ids }),
  toggleRule: (id) => set((s) => ({ enabledRules: (s.enabledRules || []).includes(id) ? s.enabledRules.filter((x) => x !== id) : [...(s.enabledRules || []), id] })),
  toggleTheme: () => set((s) => ({ theme: s.theme === "dark" ? "light" : "dark" })),
  setSidebarOpen: (v) => set({ sidebarOpen: v }),
}), { name: "bi-app", partialize: (s) => ({ selectedProduct: s.selectedProduct, excludeTestData: s.excludeTestData, enabledRules: s.enabledRules, theme: s.theme }) }));

// Real auth: session is an httpOnly cookie set by the server; nothing sensitive is stored in the browser.
export const useAuth = create((set) => ({
  user: null,
  ready: false,
  init: async () => {
    try { set({ user: (await getQuiet("/auth/me")).user, ready: true }); } catch { set({ user: null, ready: true }); }
  },
  signup: async (f) => set({ user: (await post("/auth/signup", f, { silent401: true })).user }),
  login: async (f) => set({ user: (await post("/auth/login", f, { silent401: true })).user }),
  logout: async () => { try { await post("/auth/logout", {}, { silent401: true }); } finally { set({ user: null }); } },
}));
setUnauthorizedHandler(() => useAuth.setState({ user: null }));
