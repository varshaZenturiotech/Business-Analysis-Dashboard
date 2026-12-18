import { useEffect, useState } from "react";
import { useOutletContext, useParams } from "react-router-dom";
import { CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, fmt, fmtDate } from "../lib/api.js";
import { useApp } from "../store/index.js";
import { qualityInsights, seriesInsights } from "../lib/insights.js";
import KpiCard from "../components/dashboard/KpiCard.jsx";
import Banner from "../components/dashboard/Banner.jsx";
import ChartCard, { ChartTooltip, useChartTheme } from "../components/dashboard/ChartCard.jsx";
import { Field, PALETTE, Table, Td } from "../components/dashboard/Table.jsx";

export default function CollectionView() {
  const { name } = useParams();
  const { cfg, exclude, enabled } = useOutletContext();
  const pid = useApp((s) => s.selectedProduct);
  const base = `/products/${pid}/collections/${encodeURIComponent(name)}`;
  const t = useChartTheme();
  const [profile, setProfile] = useState(null);
  const [err, setErr] = useState("");
  const [dateField, setDateField] = useState("");
  const [interval, setIv] = useState("month");
  const [metric, setMetric] = useState("count");
  const [valueField, setValueField] = useState("");
  const [distField, setDistField] = useState("");
  const [series, setSeries] = useState([]);
  const [dist, setDist] = useState([]);

  useEffect(() => {
    setProfile(null); setErr("");
    api(`${base}/profile`, { exclude }).then((p) => {
      setProfile(p); setDateField(p.dateField || "");
      setValueField(p.fields.find((f) => f.type === "number" && !f.sensitive)?.path || "");
      setDistField(p.fields.find((f) => f.type === "string" && !f.sensitive && f.distinctSample >= 2 && f.distinctSample <= 20)?.path || "");
    }).catch((e) => setErr(e.message));
  }, [base, exclude]);
  useEffect(() => {
    if (!profile || !dateField || (metric !== "count" && !valueField)) { setSeries([]); return; }
    api(`${base}/timeseries`, { dateField, interval, metric, valueField, exclude }).then(setSeries).catch((e) => setErr(e.message));
  }, [profile, dateField, interval, metric, valueField, base, exclude]);
  useEffect(() => {
    if (!distField) { setDist([]); return; }
    api(`${base}/distribution`, { field: distField, limit: 8, exclude }).then(setDist).catch((e) => setErr(e.message));
  }, [distField, base, exclude]);

  if (err) return <p role="alert" className="rounded-lg bg-rose-500/10 px-4 py-3 text-sm text-rose-500">{err}</p>;
  if (!profile) return <p className="text-sm text-slate-500">Loading {name}...</p>;

  const pick = (types) => profile.fields.filter((f) => !f.sensitive && f.path !== "_id" && types.includes(f.type));
  const data = series.map((s) => ({ ...s, label: new Date(s.period).toISOString().slice(0, interval === "month" ? 7 : 10) }));
  const insights = [...qualityInsights(profile), ...seriesInsights(series, interval)];
  const axis = { stroke: t.axis, fontSize: 12, tickLine: false, axisLine: false };
  const sel = (v, set, opts, none) => <select className="input w-auto" value={v} onChange={(e) => set(e.target.value)}>{none && <option value="">None</option>}{opts.map((o) => <option key={o}>{o}</option>)}</select>;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl">{cfg.products.find((p) => p.id === pid)?.name}: {name}</h1>
      <Banner raw={profile.rawCount} included={profile.count} rules={cfg.rules} enabled={enabled} />
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Records analysed" value={fmt(profile.count)} hint={`${profile.fields.length} fields`} />
        <KpiCard label="Excluded" value={`${profile.excludedPct}%`} status={profile.excludedPct >= 20 ? "bad" : "good"} hint={`${fmt(profile.excluded)} records`} />
        <KpiCard label="Completeness" value={profile.completeness === null ? "-" : `${profile.completeness}%`} status={profile.completeness !== null && profile.completeness < 80 ? "warn" : "good"} hint="Estimated from a sample" />
        <KpiCard label="Period" value={<span className="text-xl">{fmtDate(profile.minDate)}</span>} hint={`to ${fmtDate(profile.maxDate)}`} />
      </div>

      <ChartCard title="Key findings">
        {insights.length ? <ul className="list-disc space-y-2 pl-5 text-sm">{insights.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-sm text-slate-500">Not enough data for findings.</p>}
      </ChartCard>

      <ChartCard title="Trend">
        <div className="mb-4 flex flex-wrap gap-4">
          <Field label="Date field">{sel(dateField, setDateField, pick(["date"]).map((f) => f.path), true)}</Field>
          <Field label="Interval">{sel(interval, setIv, ["day", "week", "month"])}</Field>
          <Field label="Metric"><select className="input w-auto" value={metric} onChange={(e) => setMetric(e.target.value)}><option value="count">Count of records</option><option value="sum">Sum</option><option value="avg">Average</option></select></Field>
          {metric !== "count" && <Field label="Value field">{sel(valueField, setValueField, pick(["number"]).map((f) => f.path))}</Field>}
        </div>
        {data.length ? <ResponsiveContainer width="100%" height={320}><LineChart data={data}>
          <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={fmt} />
          <Tooltip content={<ChartTooltip format={fmt} />} /><Line type="monotone" name="Value" dataKey="value" stroke="#6366F1" strokeWidth={2} dot={{ r: 3 }} />
        </LineChart></ResponsiveContainer> : <p className="text-sm text-slate-500">No date field available for a trend.</p>}
      </ChartCard>

      <ChartCard title="Distribution">
        <div className="mb-4"><Field label="Field">{sel(distField, setDistField, pick(["string", "boolean", "number"]).map((f) => f.path), true)}</Field></div>
        {dist.length ? <div className="grid gap-6 lg:grid-cols-2">
          <ResponsiveContainer width="100%" height={300}><PieChart>
            <Pie data={dist} dataKey="count" nameKey="label" innerRadius={55} outerRadius={105} stroke="none">{dist.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}</Pie>
            <Tooltip content={<ChartTooltip format={fmt} />} /><Legend />
          </PieChart></ResponsiveContainer>
          <Table head={["Value", "Count", "Share of top values"]}>{dist.map((d) => <tr key={d.label}><Td>{d.label}</Td><Td>{fmt(d.count)}</Td><Td>{d.pct}%</Td></tr>)}</Table>
        </div> : <p className="text-sm text-slate-500">Pick a field to see its breakdown.</p>}
      </ChartCard>

      <section className="card"><h3 className="p-6 pb-2 text-base">Internal / test data check</h3>
        <p className="px-6 pb-4 text-sm text-slate-500">Counts are per rule on all records. A record can match several rules, so they may overlap.</p>
        <Table head={["Rule", "Records matched", "Status"]}>
          {profile.exclusions.map((x) => <tr key={x.id}><Td>{x.label}</Td><Td>{x.applies ? fmt(x.matched) : "n/a"}</Td><Td>{!x.applies ? "No matching field in this collection" : x.enabled ? "Excluded" : "Included"}</Td></tr>)}
        </Table>
      </section>

      <section className="card"><h3 className="p-6 text-base">Field quality</h3>
        <Table head={["Field", "Type", "Missing", "Note"]}>
          {profile.fields.map((f) => <tr key={f.path}><Td>{f.path}</Td><Td>{f.type}</Td><Td bad={f.missingPct >= 20}>{f.missingPct}%</Td><Td>{f.sensitive ? "Masked (sensitive)" : f.mixedTypes ? "Mixed types" : ""}</Td></tr>)}
        </Table>
      </section>
    </div>
  );
}
