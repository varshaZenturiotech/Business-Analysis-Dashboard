import { fmt } from "../../lib/api.js";

// Shown on every analysis page: exactly how many records were removed, and by which rules
export default function Banner({ raw, included, rules, enabled }) {
  const excluded = raw - included;
  const on = rules.filter((r) => enabled.includes(r.id)).map((r) => r.label);
  return (
    <div className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-4 py-3 text-sm text-slate-700 dark:text-slate-200">
      {on.length
        ? <>Showing <b>{fmt(included)}</b> of {fmt(raw)} records. Excluded <b className="text-rose-500">{fmt(excluded)}</b> ({raw ? ((excluded / raw) * 100).toFixed(1) : 0}%): {on.join(", ")}.</>
        : <>No exclusions applied. Showing all <b>{fmt(raw)}</b> records, including any internal or test data.</>}
    </div>
  );
}
