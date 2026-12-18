import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, fmt } from "../lib/api.js";
import Banner from "../components/dashboard/Banner.jsx";
import ChartCard, { ChartTooltip, useChartTheme } from "../components/dashboard/ChartCard.jsx";
import { Table, Td } from "../components/dashboard/Table.jsx";

export default function Compare() {
  const { cfg, exclude, enabled } = useOutletContext();
  const [rows, setRows] = useState(null);
  const [biz, setBiz] = useState(null);
  const [err, setErr] = useState("");
  const t = useChartTheme();
  useEffect(() => { setRows(null); setErr(""); api("/compare", { exclude }).then(setRows).catch((e) => setErr(e.message)); api("/business", { exclude }).then(setBiz).catch(() => setBiz([])); }, [exclude]);

  if (err) return <p role="alert" className="rounded-lg bg-rose-500/10 px-4 py-3 text-sm text-rose-500">{err}</p>;
  if (!rows) return <p className="text-sm text-slate-500">Comparing all products. This can take a minute.</p>;
  const raw = rows.reduce((a, r) => a + r.totalRaw, 0), inc = rows.reduce((a, r) => a + r.totalRecords, 0);
  const axis = { stroke: t.axis, fontSize: 12, tickLine: false, axisLine: false };
  return (
    <div className="space-y-6">
      <h1 className="text-2xl">Product comparison</h1>
      <Banner raw={raw} included={inc} rules={cfg.rules} enabled={enabled} />
      {biz && biz.length > 0 && (
        <section className="card"><h3 className="p-6 pb-2 text-base">Business scorecard</h3>
          <p className="px-6 pb-4 text-sm text-slate-500">Active users are distinct users in the last complete month. Gone quiet = users last active more than 2 months ago, as a share of everyone ever active.</p>
          <Table head={["Product", "Active users", "vs previous month", "New-user retention", "Gone quiet", "Biggest issue"]}>
            {biz.map((p) => {
              const m = p.kpis?.find((k) => k.key === "mau"), lc = p.lifecycle;
              const quiet = lc ? Math.round(((lc.lapsing + lc.lost) / ((lc.active + lc.lapsing + lc.lost) || 1)) * 100) : null;
              const top = p.topInsights?.[0];
              return <tr key={p.id}><Td>{p.name}</Td><Td>{p.available ? m?.display : "-"}</Td>
                <Td bad={m?.changePct < 0}>{m?.changePct == null ? "-" : `${m.changePct >= 0 ? "+" : ""}${m.changePct}%`}</Td>
                <Td bad={p.retention !== null && p.retention < 25}>{p.retention === null ? "-" : `${p.retention}%`}</Td>
                <Td>{quiet === null ? "-" : `${quiet}%`}</Td><td className="px-4 py-3">{p.available ? top?.title || "None" : "Needs configuration"}</td></tr>;
            })}
          </Table>
        </section>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Records per product" subtitle="Real vs excluded">
          <ResponsiveContainer width="100%" height={300}><BarChart data={rows.map((r) => ({ name: r.name, "Real data": r.totalRecords, Excluded: r.excluded }))}>
            <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis {...axis} tickFormatter={fmt} />
            <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={fmt} />} /><Legend />
            <Bar dataKey="Real data" stackId="a" fill="#6366F1" /><Bar dataKey="Excluded" stackId="a" fill="#F43F5E" radius={[4, 4, 0, 0]} />
          </BarChart></ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Average data completeness" subtitle="Percent of expected fields present">
          <ResponsiveContainer width="100%" height={300}><BarChart data={rows.map((r) => ({ name: r.name, Completeness: r.avgCompleteness ?? 0 }))}>
            <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="name" {...axis} /><YAxis domain={[0, 100]} {...axis} unit="%" />
            <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={(v) => `${v}%`} />} />
            <Bar dataKey="Completeness" fill="#10B981" radius={[4, 4, 0, 0]} />
          </BarChart></ResponsiveContainer>
        </ChartCard>
      </div>
      <section className="card"><h3 className="p-6 text-base">Summary</h3>
        <Table head={["Product", "Collections", "Real records", "Total", "Excluded", "Completeness", "Empty collections"]}>
          {rows.map((r) => <tr key={r.id}><Td>{r.name}</Td><Td>{r.collectionCount}</Td><Td>{fmt(r.totalRecords)}</Td><Td>{fmt(r.totalRaw)}</Td><Td bad={r.excludedPct >= 20}>{r.excludedPct}%</Td><Td warn={r.avgCompleteness !== null && r.avgCompleteness < 80}>{r.avgCompleteness ?? "-"}%</Td><Td>{r.emptyCollections}</Td></tr>)}
        </Table>
      </section>
    </div>
  );
}
