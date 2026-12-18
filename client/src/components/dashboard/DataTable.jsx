import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fmt, fmtDate } from "../../lib/api.js";

const COLS = [
  { k: "name", l: "Collection" }, { k: "count", l: "Analysed", n: 1 }, { k: "rawCount", l: "Total", n: 1 },
  { k: "excludedPct", l: "Excluded", n: 1 }, { k: "completeness", l: "Completeness", n: 1 }, { k: "minDate", l: "From" }, { k: "maxDate", l: "To" },
];
const PAGE = 10;

export default function DataTable({ rows }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState({ k: "count", dir: -1 });
  const [page, setPage] = useState(0);

  const view = useMemo(() => {
    const f = rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
    return f.sort((a, b) => {
      const x = a[sort.k] ?? -Infinity, y = b[sort.k] ?? -Infinity;
      return (x > y ? 1 : x < y ? -1 : 0) * sort.dir;
    });
  }, [rows, q, sort]);
  const pages = Math.max(1, Math.ceil(view.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const cell = (r, k) => (k === "minDate" || k === "maxDate" ? fmtDate(r[k]) : k === "excludedPct" ? `${r[k]}%` : k === "completeness" ? (r[k] === null ? "-" : `${r[k]}%`) : k === "name" ? r[k] : fmt(r[k]));
  const flag = (r, k) => (k === "excludedPct" && r[k] >= 20 ? "text-rose-500 font-medium" : k === "completeness" && r[k] !== null && r[k] < 80 ? "text-amber-500 font-medium" : "");

  return (
    <section className="card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-6">
        <h3 className="text-base">All collections</h3>
        <input className="input max-w-xs" type="search" placeholder="Search collections" aria-label="Search collections" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-y border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60">
            <tr>{COLS.map((c) => (
              <th key={c.k} aria-sort={sort.k === c.k ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className="px-6 py-3 font-medium text-slate-600 dark:text-slate-300">
                <button onClick={() => setSort({ k: c.k, dir: sort.k === c.k ? -sort.dir : c.n ? -1 : 1 })} className="inline-flex items-center gap-1 hover:text-indigo-500">
                  {c.l}<span aria-hidden className="text-xs text-indigo-500">{sort.k === c.k ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
                </button></th>))}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {view.slice(cur * PAGE, cur * PAGE + PAGE).map((r) => (
              <tr key={r.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                {COLS.map((c) => <td key={c.k} className={`whitespace-nowrap px-6 py-3 ${c.k === "name" ? "font-medium text-slate-800 dark:text-white" : ""} ${flag(r, c.k)}`}>{c.k === "name" ? <Link className="hover:text-indigo-500 hover:underline" to={`/collections/${encodeURIComponent(r.name)}`}>{r.name}</Link> : cell(r, c.k)}</td>)}
              </tr>))}
            {!view.length && <tr><td colSpan={COLS.length} className="px-6 py-10 text-center text-slate-500">No collections match “{q}”. Clear the search to see all.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between p-4 text-sm text-slate-500">
        <span>{view.length} collections</span>
        <div className="flex items-center gap-2">
          <button className="btn-ghost" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</button>
          <span>Page {cur + 1} of {pages}</span>
          <button className="btn-ghost" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button>
        </div>
      </div>
    </section>
  );
}
