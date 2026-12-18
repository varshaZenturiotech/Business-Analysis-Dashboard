const tone = { good: "text-emerald-500", warn: "text-amber-500", bad: "text-rose-500" };

// `trend` = { pct, label } for period change; `status` = good | warn | bad for threshold-based hints
export default function KpiCard({ label, value, trend, status, hint }) {
  const up = trend?.pct >= 0;
  return (
    <div className="card p-6">
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-2 text-3xl font-bold text-indigo-500">{value}</p>
      {trend && trend.pct !== null && (
        <p className={`mt-2 text-sm font-medium ${up ? "text-emerald-500" : "text-rose-500"}`}>
          {up ? "▲" : "▼"} {Math.abs(trend.pct).toFixed(1)}% <span className="font-normal text-slate-500">{trend.label}</span>
        </p>
      )}
      {!trend && hint && <p className={`mt-2 text-sm ${tone[status] || "text-slate-500"}`}>{hint}</p>}
    </div>
  );
}
