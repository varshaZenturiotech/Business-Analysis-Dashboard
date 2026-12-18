import { useMemo, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useConfig, useExclude, useOverview } from "../../hooks/useDashboardData.js";
import { useApp, useAuth } from "../../store/index.js";
import { fmt } from "../../lib/api.js";
import ProductSwitcher from "../filters/ProductSwitcher.jsx";
import ExcludeToggle from "../filters/ExcludeToggle.jsx";
import RuleFilters from "../filters/RuleFilters.jsx";

const link = ({ isActive }) => `block truncate rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-indigo-500/15 text-indigo-400" : "text-slate-300 hover:bg-slate-800"}`;

export default function Shell() {
  const { cfg, err } = useConfig();
  const exclude = useExclude();
  const overview = useOverview(cfg, exclude);
  const { user, logout } = useAuth();
  const { theme, toggleTheme, sidebarOpen, setSidebarOpen, excludeTestData, enabledRules } = useApp();
  const [q, setQ] = useState("");
  useLocation(); // close the mobile drawer on navigation via link onClick below
  const initials = user.name.split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const enabled = excludeTestData ? enabledRules || [] : [];
  const cols = useMemo(() => (overview.data?.collections || []).filter((c) => c.name.toLowerCase().includes(q.toLowerCase())), [overview.data, q]);
  const close = () => setSidebarOpen(false);

  return (
    <div className="min-h-screen lg:pl-72">
      {sidebarOpen && <div className="fixed inset-0 z-30 bg-slate-950/60 lg:hidden" onClick={close} />}
      <aside aria-label="Sidebar" className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-slate-900 p-6 transition-transform lg:translate-x-0 ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <p className="text-lg font-bold text-white">Business Analysis</p>
        <div className="mt-6">{cfg && <RuleFilters rules={cfg.rules} />}</div>
        <nav className="mt-6 space-y-1" onClick={close}>
          <NavLink to="/" end className={link}>Business insights</NavLink>
          <NavLink to="/data" className={link}>Data overview</NavLink>
          <NavLink to="/compare" className={link}>Compare all products</NavLink>
          <NavLink to="/report" className={link}>Report: preview and PDF</NavLink>
          <NavLink to="/import" className={link}>Import data files</NavLink>
        </nav>
        <input className="mt-5 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white placeholder:text-slate-500" placeholder="Search collections" aria-label="Search collections" value={q} onChange={(e) => setQ(e.target.value)} />
        <nav className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto" onClick={close}>
          {cols.map((c) => <NavLink key={c.name} to={`/collections/${encodeURIComponent(c.name)}`} className={link}><span className="flex justify-between gap-2"><span className="truncate">{c.name}</span><span className="text-slate-500">{fmt(c.count)}</span></span></NavLink>)}
        </nav>
        <div className="mt-4 border-t border-slate-800 pt-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-500 text-sm font-medium text-white">{initials}</span>
            <div className="min-w-0"><p className="truncate text-sm font-medium text-white">{user.name}</p><p className="truncate text-xs text-slate-400">{user.email}</p></div>
          </div>
          <button onClick={logout} className="mt-4 w-full rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800">Log out</button>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-slate-200 bg-white/90 px-6 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/90">
        <button className="btn-ghost lg:hidden" aria-label="Open menu" onClick={() => setSidebarOpen(true)}>Menu</button>
        <ProductSwitcher products={cfg?.products} />
        <div className="ml-auto flex items-center gap-4"><ExcludeToggle />
          <button className="btn-ghost" onClick={toggleTheme}>{theme === "dark" ? "Light" : "Dark"}</button></div>
      </header>

      <main className="p-6 lg:p-8">
        {cfg?.demo && <p className="mb-6 rounded-lg bg-amber-500/10 px-4 py-2 text-sm font-medium text-amber-600 dark:text-amber-400">Demo mode: all numbers are dummy data, not real records.</p>}
        {err && <p role="alert" className="mb-6 rounded-lg bg-rose-500/10 px-4 py-2 text-sm text-rose-500">Could not load configuration: {err}</p>}
        {cfg && enabledRules && <Outlet context={{ cfg, overview, exclude, enabled }} />}
      </main>
    </div>
  );
}
