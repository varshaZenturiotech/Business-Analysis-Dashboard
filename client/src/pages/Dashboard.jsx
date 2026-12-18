import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { api, fmt } from "../lib/api.js";
import { useApp } from "../store/index.js";
import Banner from "../components/dashboard/Banner.jsx";
import KpiCard from "../components/dashboard/KpiCard.jsx";
import ChartCard, { ChartTooltip, useChartTheme } from "../components/dashboard/ChartCard.jsx";
import DataTable from "../components/dashboard/DataTable.jsx";

export default function Dashboard() {
  const { cfg, overview, enabled } = useOutletContext();
  const selectedProduct = useApp((s) => s.selectedProduct);
  const { data, trend, err, loading } = overview;
  const [inventory, setInventory] = useState(null);
  const [domainInventory, setDomainInventory] = useState(null);
  const [selectedDomain, setSelectedDomain] = useState("all");
  const t = useChartTheme();
  const name = cfg.products.find((p) => p.id === selectedProduct)?.name;

  useEffect(() => {
    if (!selectedProduct) return;
    let live = true;
    api(`/products/${selectedProduct}/collections/inventory`, { exclude: enabled.join(",") }).then((d) => live && setInventory(d)).catch(() => live && setInventory(null));
    api(`/products/${selectedProduct}/collections/domains`, { exclude: enabled.join(",") }).then((d) => live && setDomainInventory(d)).catch(() => live && setDomainInventory(null));
    return () => { live = false; };
  }, [selectedProduct, enabled]);

  if (err) return <p role="alert" className="rounded-lg bg-rose-500/10 px-4 py-3 text-sm text-rose-500">Could not load {name}: {err}</p>;
  if (loading || !data) return <div className="space-y-6" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="card h-32 animate-pulse" />)}<p className="text-sm text-slate-500">Analysing {name}. The first load can take a minute.</p></div>;

  const rows = data.collections;
  const filteredInventoryCollections = inventory ? inventory.collections.filter((c) => selectedDomain === "all" || c.domain?.id === selectedDomain) : [];
  const top = [...rows].sort((a, b) => b.count - a.count).slice(0, 10).map((c) => ({ name: c.name, "Real data": c.count, Excluded: c.excluded }));
  const share = [...rows].filter((c) => c.rawCount > 0).sort((a, b) => b.excludedPct - a.excludedPct).slice(0, 10).map((c) => ({ name: c.name, "Excluded %": c.excludedPct }));
  const exStatus = data.excludedPct >= 20 ? "bad" : data.excludedPct >= 10 ? "warn" : "good";
  const cmpStatus = data.avgCompleteness === null ? undefined : data.avgCompleteness < 80 ? "warn" : "good";
  const axis = { stroke: t.axis, fontSize: 12, tickLine: false, axisLine: false };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl">{name} overview</h1>
        <div className="mt-3"><Banner raw={data.totalRaw} included={data.totalRecords} rules={cfg.rules} enabled={enabled} /></div>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Records analysed" value={fmt(data.totalRecords)} hint={`${fmt(data.collectionCount)} collections, ${data.emptyCollections} empty`} />
        <KpiCard label={trend ? `Monthly volume: ${trend.collection}` : "Monthly volume"} value={trend ? fmt(trend.last) : "-"} trend={trend && { pct: trend.pct, label: "vs previous month" }} hint="No dated collection to compare" />
        <KpiCard label="Internal / test share" value={`${data.excludedPct}%`} status={exStatus} hint={exStatus === "bad" ? "Raw totals would overstate real usage" : exStatus === "warn" ? "Worth reviewing" : "Within a healthy range"} />
        <KpiCard label="Avg completeness" value={data.avgCompleteness === null ? "-" : `${data.avgCompleteness}%`} status={cmpStatus} hint={cmpStatus === "warn" ? "Below the 80% target" : "Estimated from a sample"} />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Top collections" subtitle="Real vs excluded records">
          <ResponsiveContainer width="100%" height={340}>
            <BarChart data={top} layout="vertical" margin={{ left: 8, right: 8 }}>
              <CartesianGrid stroke={t.grid} horizontal={false} />
              <XAxis type="number" {...axis} tickFormatter={fmt} />
              <YAxis type="category" dataKey="name" width={130} {...axis} />
              <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={fmt} />} />
              <Legend />
              <Bar dataKey="Real data" stackId="a" fill="#6366F1" />
              <Bar dataKey="Excluded" stackId="a" fill="#F43F5E" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Internal / test share by collection" subtitle="Collections above 20% are flagged in the table">
          <ResponsiveContainer width="100%" height={340}>
            <BarChart data={share} layout="vertical" margin={{ left: 8, right: 8 }}>
              <CartesianGrid stroke={t.grid} horizontal={false} />
              <XAxis type="number" domain={[0, 100]} {...axis} unit="%" />
              <YAxis type="category" dataKey="name" width={130} {...axis} />
              <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={(v) => `${v}%`} />} />
              <Bar dataKey="Excluded %" fill="#F59E0B" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {domainInventory && (
        <section className="card p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg">Business domain mix</h2>
              <p className="text-sm text-slate-500">Collections grouped by business domain using schema evidence and product-specific overrides.</p>
            </div>
            <div className="text-sm text-slate-500">{domainInventory.totalDomains} domains</div>
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => setSelectedDomain("all")} className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${selectedDomain === "all" ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600"}`}>
              All domains
            </button>
            {domainInventory.domainSummary.map((domain) => (
              <button key={domain.id} type="button" onClick={() => setSelectedDomain(domain.id)} className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${selectedDomain === domain.id ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600"}`}>
                {domain.label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {domainInventory.domainSummary.map((domain) => (
              <button key={domain.id} type="button" onClick={() => setSelectedDomain(domain.id)} className={`rounded-lg border p-3 text-left transition ${selectedDomain === domain.id ? "border-emerald-500 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-900/20" : "border-slate-200 bg-slate-50 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900/40 dark:hover:border-slate-500"}`}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-slate-700 dark:text-slate-200">{domain.label}</span>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-slate-700 dark:text-slate-200">{domain.count} collections</span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  <div>{fmt(domain.records)} records</div>
                  <div>{domain.included} included · {domain.awaitingReview} review · {domain.excluded} excluded</div>
                  <div className="mt-2 line-clamp-2">{domain.collections.slice(0, 3).join(", ")}{domain.collections.length > 3 ? `, +${domain.collections.length - 3} more` : ""}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {inventory && (
        <section className="card p-6">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg">Collection inventory</h2>
              <p className="text-sm text-slate-500">Included, excluded or awaiting review based on schema signals, date fields and user/org identifiers.</p>
            </div>
            <div className="text-sm text-slate-500">{inventory.totals.included} included · {inventory.totals.awaitingReview} review · {inventory.totals.excluded} excluded</div>
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/70">
                <tr>
                  <th className="px-3 py-2">Collection</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Count</th>
                  <th className="px-3 py-2">Domain</th>
                  <th className="px-3 py-2">Date / user / org</th>
                  <th className="px-3 py-2">Reason</th>
                </tr>
              </thead>
              <tbody>
                {filteredInventoryCollections.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="px-3 py-4 text-sm text-slate-500 dark:text-slate-400">
                      No collections match the selected domain filter.
                    </td>
                  </tr>
                ) : filteredInventoryCollections.slice(0, 25).map((c) => (
                  <tr key={c.name} className="border-t border-slate-200 dark:border-slate-700 align-top">
                    <td className="px-3 py-2 font-medium">{c.name}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${c.status === "included" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" : c.status === "awaiting_review" ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300" : "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"}`}>
                        {c.status === "included" ? "Included" : c.status === "awaiting_review" ? "Awaiting review" : "Excluded"}
                      </span>
                    </td>
                    <td className="px-3 py-2">{fmt(c.count)}</td>
                    <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      {c.domain?.manualReview ? "Manual review" : c.domain?.label || "—"}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      {c.dateFields.length ? `Dates: ${c.dateFields.slice(0, 2).join(", ")}` : "No date"}
                      {c.userFields.length ? ` · Users: ${c.userFields.slice(0, 2).join(", ")}` : ""}
                      {c.orgFields.length ? ` · Org: ${c.orgFields.slice(0, 2).join(", ")}` : ""}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">{c.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <DataTable rows={rows} />
    </div>
  );
}
