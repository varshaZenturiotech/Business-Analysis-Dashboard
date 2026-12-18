import { useApp } from "../../store/index.js";

export const useChartTheme = () => {
  const dark = useApp((s) => s.theme === "dark");
  return { grid: dark ? "#1e293b" : "#e2e8f0", axis: dark ? "#94a3b8" : "#64748b", cursor: dark ? "#1e293b" : "#f1f5f9" };
};

// Dark tooltip with white text on both themes, matching the design system
export function ChartTooltip({ active, payload, label, format = (v) => v }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white shadow-lg">
      <p className="mb-1 font-medium">{label}</p>
      {payload.map((p) => <p key={p.dataKey} className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ background: p.color || p.fill }} />{p.name}: {format(p.value)}</p>)}
    </div>
  );
}

export default function ChartCard({ title, subtitle, children }) {
  return (
    <section className="card p-6">
      <h3 className="text-base">{title}</h3>
      {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
