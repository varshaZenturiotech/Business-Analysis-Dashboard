import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, fmt } from "../lib/api.js";
import { useApp } from "../store/index.js";
import Banner from "../components/dashboard/Banner.jsx";
import KpiCard from "../components/dashboard/KpiCard.jsx";
import ChartCard, { ChartTooltip, useChartTheme } from "../components/dashboard/ChartCard.jsx";
import { Table, Td } from "../components/dashboard/Table.jsx";

const SEV = {
  risk: { label: "Risk", border: "border-l-rose-500", tag: "text-rose-500" },
  opportunity: { label: "Opportunity", border: "border-l-amber-500", tag: "text-amber-500" },
  positive: { label: "Working well", border: "border-l-emerald-500", tag: "text-emerald-500" },
  info: { label: "Note", border: "border-l-indigo-400", tag: "text-indigo-400" },
};
const monthName = (k) => new Date(`${k}-01T00:00:00Z`).toLocaleString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const pctText = (v) => (v === null || v === undefined ? "-" : `${v}%`);

function InsightCard({ it }) {
  const s = SEV[it.severity] || SEV.info;
  const actionText = it.recommendedAction || it.action || "Keep monitoring.";
  return (
    <li className={`card border-l-4 ${s.border} p-5`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-xs font-semibold uppercase tracking-wide ${s.tag}`}>{s.label}</p>
        {it.confidence && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">{it.confidence}</span>}
      </div>
      <p className="mt-1 text-base font-semibold">{it.businessFinding || it.title}</p>
      <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-200">{it.title}</p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{it.detail}</p>

      <dl className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
        {it.supportingMetric && <div><dt className="font-semibold uppercase tracking-wide text-slate-500">Metric</dt><dd>{it.supportingMetric}</dd></div>}
        {it.reportingPeriod && <div><dt className="font-semibold uppercase tracking-wide text-slate-500">Period</dt><dd>{it.reportingPeriod}</dd></div>}
        {it.comparison && <div><dt className="font-semibold uppercase tracking-wide text-slate-500">Comparison</dt><dd>{it.comparison}</dd></div>}
        {it.whyItMatters && <div><dt className="font-semibold uppercase tracking-wide text-slate-500">Why it matters</dt><dd>{it.whyItMatters}</dd></div>}
        {it.evidence && <div><dt className="font-semibold uppercase tracking-wide text-slate-500">Evidence</dt><dd>{it.evidence}</dd></div>}
        {it.suggestedKpi && <div><dt className="font-semibold uppercase tracking-wide text-slate-500">Monitor</dt><dd>{it.suggestedKpi}</dd></div>}
      </dl>

      <p className="mt-3 text-sm"><b>Action:</b> {actionText}</p>
    </li>
  );
}

// Simple labelled bars for shares (segments, outcomes, lifecycle)
function ShareBars({ rows, color = "bg-indigo-500" }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[9rem_1fr_6rem] items-center gap-3 text-sm">
          <span className="truncate" title={r.label}>{r.label}</span>
          <span className="h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><span className={`block h-full rounded-full ${r.color || color}`} style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="text-right text-slate-500">{r.display}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Insights() {
  const { cfg, exclude, enabled, overview } = useOutletContext();
  const pid = useApp((s) => s.selectedProduct);
  const name = cfg.products.find((p) => p.id === pid)?.name;
  const t = useChartTheme();
  const [b, setB] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!pid) return;
    let live = true;
    setB(null); setErr("");
    api(`/products/${pid}/business`, { exclude }).then((d) => live && setB(d)).catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [pid, exclude]);

  if (err) return <p role="alert" className="rounded-lg bg-rose-500/10 px-4 py-3 text-sm text-rose-500">Could not load business insights for {name}: {err}</p>;
  if (!b) return <div className="space-y-6" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="card h-32 animate-pulse" />)}<p className="text-sm text-slate-500">Analysing {name}. The first load can take a minute.</p></div>;

  const axis = { stroke: t.axis, fontSize: 12, tickLine: false, axisLine: false };
  const od = overview?.data;
  const header = (
    <div>
      <h1 className="text-2xl">{name}: business insights</h1>
      {od && <div className="mt-3"><Banner raw={od.totalRaw} included={od.totalRecords} rules={cfg.rules} enabled={enabled} /></div>}
    </div>
  );
  if (!b.available) return <div className="space-y-6">{header}<p className="card p-6 text-sm">{b.reason}</p></div>;

  const { growth, retention, engagement: e, segments, outcomes, campaigns, accounts } = b;
  const complete = growth.months.filter((m) => !m.partial);
  const mauSeries = complete.map((m) => ({ label: monthName(m.label), "Active users": m.activeUsers }));
  const split = complete.filter((m) => !m.baseline).map((m) => ({ label: monthName(m.label), "New users": m.newUsers, "Returning users": m.returningUsers }));
  const lc = e.lifecycle, lcTotal = lc.active + lc.lapsing + lc.lost || 1;
  const lcRows = [
    { label: "Active (last 2 months)", value: lc.active, color: "bg-emerald-500" },
    { label: "Lapsing (2-3 months ago)", value: lc.lapsing, color: "bg-amber-500" },
    { label: "Lost (over 3 months ago)", value: lc.lost, color: "bg-rose-500" },
  ].map((r) => ({ ...r, display: `${fmt(r.value)} (${Math.round((r.value / lcTotal) * 100)}%)` }));
  const mauNote = b.kpis.find((k) => k.note)?.note;

  return (
    <div className="space-y-6">
      {header}

      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-5">
        {b.kpis.slice(0, 5).map((k) => (
          <KpiCard key={k.key} label={`${k.label}, ${k.sub}`} value={k.display}
            trend={k.changePct !== null && k.changePct !== undefined ? { pct: k.changePct, label: "vs previous month" } : undefined}
            hint={k.sub} />
        ))}
      </div>
      {mauNote && <p className="-mt-3 text-sm text-slate-500">{mauNote} (month in progress, so it is not compared with full months).</p>}

      <section>
        <h2 className="mb-3 text-lg">What stands out</h2>
        <ul className="grid gap-4 xl:grid-cols-2">{b.insights.map((it, i) => <InsightCard key={i} it={it} />)}</ul>
        {!b.insights.length && <p className="text-sm text-slate-500">Nothing crossed the reporting thresholds.</p>}
      </section>

      <h2 className="pt-2 text-lg">Growth and adoption</h2>
      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Active users per month" subtitle="Distinct users with at least one record in the month">
          <ResponsiveContainer width="100%" height={280}><LineChart data={mauSeries}>
            <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={fmt} />
            <Tooltip content={<ChartTooltip format={fmt} />} /><Line type="monotone" dataKey="Active users" stroke="#6366F1" strokeWidth={2} dot={{ r: 3 }} />
          </LineChart></ResponsiveContainer>
        </ChartCard>
        <ChartCard title="Where active users came from" subtitle="New (first seen that month) versus returning">
          <ResponsiveContainer width="100%" height={280}><BarChart data={split}>
            <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={fmt} />
            <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={fmt} />} /><Legend />
            <Bar dataKey="New users" stackId="a" fill="#10B981" /><Bar dataKey="Returning users" stackId="a" fill="#6366F1" radius={[4, 4, 0, 0]} />
          </BarChart></ResponsiveContainer>
        </ChartCard>
      </div>
      {growth.signups?.length > 1 && (
        <ChartCard title="New registrations per month" subtitle={`From ${b.sources.signup}. The latest month may be incomplete.`}>
          <ResponsiveContainer width="100%" height={220}><BarChart data={growth.signups.slice(-18).map((s) => ({ label: monthName(s.label), Registrations: s.value }))}>
            <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={fmt} />
            <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={fmt} />} /><Bar dataKey="Registrations" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
          </BarChart></ResponsiveContainer>
        </ChartCard>
      )}

      <h2 className="pt-2 text-lg">Retention and engagement</h2>
      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Do people come back?" subtitle="Share of each month's users who are active again the next month">
          <Table head={["Month", "Active", "Back next month", "% back", "New users", "% new back"]}>
            {retention.rows.slice(-8).map((r) => (
              <tr key={r.label}><Td>{monthName(r.label)}</Td><Td>{fmt(r.activeUsers)}</Td><Td>{fmt(r.returnedNext)}</Td>
                <Td bad={r.returnedPct !== null && r.returnedPct < 25}>{pctText(r.returnedPct)}</Td><Td>{r.newUsers === null ? "-" : fmt(r.newUsers)}</Td>
                <Td bad={r.newReturnedPct !== null && r.newReturnedPct < 25}>{pctText(r.newReturnedPct)}</Td></tr>
            ))}
          </Table>
        </ChartCard>
        <ChartCard title="Where everyone who has ever been active stands today" subtitle={`${fmt(e.everActive)} users in total`}>
          <ShareBars rows={lcRows} />
          <ul className="mt-5 list-disc space-y-1 pl-5 text-sm">
            {e.perActiveUser !== null && <li>Each active user generated {e.perActiveUser} records in {b.latestMonthLabel}.</li>}
            {e.topDecileShare !== null && <li>The most active 10% of users generate {e.topDecileShare}% of all activity.</li>}
            {e.oneAndDonePct !== null && <li>{e.oneAndDonePct}% of users who had the chance to return were only ever active in one month.</li>}
          </ul>
        </ChartCard>
      </div>
      {e.hourly.some((h) => h.value) && (
        <div className="grid gap-6 xl:grid-cols-2">
          <ChartCard title={`Activity by hour of day (${b.sources.timezone})`} subtitle={`Peak ${String(e.peakHour).padStart(2, "0")}:00. ${pctText(e.nightShare)} of activity is between midnight and 6 am.`}>
            <ResponsiveContainer width="100%" height={240}><BarChart data={e.hourly.map((h) => ({ label: h.label.slice(0, 2), Activity: h.value }))}>
              <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="label" {...axis} interval={2} /><YAxis {...axis} tickFormatter={fmt} />
              <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={fmt} />} /><Bar dataKey="Activity" fill="#6366F1" radius={[3, 3, 0, 0]} />
            </BarChart></ResponsiveContainer>
          </ChartCard>
          <ChartCard title="Activity by day of week" subtitle={`${pctText(e.weekendShare)} of activity happens at weekends. Based on ${e.basedOn.join(", ")}.`}>
            <ResponsiveContainer width="100%" height={240}><BarChart data={e.weekday.map((d) => ({ label: d.label, Activity: d.value }))}>
              <CartesianGrid stroke={t.grid} vertical={false} /><XAxis dataKey="label" {...axis} /><YAxis {...axis} tickFormatter={fmt} />
              <Tooltip cursor={{ fill: t.cursor }} content={<ChartTooltip format={fmt} />} /><Bar dataKey="Activity" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
            </BarChart></ResponsiveContainer>
          </ChartCard>
        </div>
      )}

      {segments.length > 0 && <>
        <h2 className="pt-2 text-lg">Who the users are</h2>
        <div className="grid gap-6 xl:grid-cols-2">
          {segments.map((s) => (
            <ChartCard key={s.field} title={s.field} subtitle={`Share of ${s.unit}, ${fmt(s.total)} in total`}>
              <ShareBars rows={s.rows.map((r) => ({ label: r.label, value: r.count, display: `${r.pct}%` }))} />
            </ChartCard>
          ))}
        </div>
      </>}

      {outcomes.length > 0 && <>
        <h2 className="pt-2 text-lg">Outcomes and satisfaction</h2>
        <div className="grid gap-6 xl:grid-cols-2">
          {outcomes.map((o) => o.kind === "rating"
            ? <ChartCard key={o.collection + o.field} title={`${o.collection}: ${o.field}`} subtitle={`${fmt(o.total)} rated records`}><p className="text-3xl font-bold text-indigo-500">{o.avg}</p><p className="mt-1 text-sm text-slate-500">average</p></ChartCard>
            : <ChartCard key={o.collection + o.field} title={`${o.collection}: ${o.field}`} subtitle={`${fmt(o.total)} records`}>
                <ShareBars rows={o.rows.map((r) => ({ label: r.label, value: r.count, display: `${r.pct}%` }))} />
              </ChartCard>)}
        </div>
      </>}

      {(campaigns || accounts) && <h2 className="pt-2 text-lg">Commercial view</h2>}
      {campaigns && (
        <ChartCard title={`Campaign efficiency (${campaigns.collection})`} subtitle="Which channels turn spend into conversions">
          <Table head={[campaigns.channelField || "Group", "Campaigns", `Spend (${campaigns.currency})`, "Conversions", "Cost per conversion", "Conversion rate"]}>
            {[...campaigns.rows, { label: "Total", ...campaigns.totals, conversionRate: null }].map((r) => (
              <tr key={r.label} className={r.label === "Total" ? "font-semibold" : ""}><Td>{r.label}</Td><Td>{fmt(r.campaigns)}</Td><Td>{fmt(r.spend)}</Td><Td>{fmt(r.conversions)}</Td>
                <Td>{r.costPerConversion === null ? "-" : `${campaigns.currency} ${fmt(r.costPerConversion)}`}</Td><Td>{pctText(r.conversionRate)}</Td></tr>
            ))}
          </Table>
        </ChartCard>
      )}
      {accounts && (
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Accounts" value={fmt(accounts.accounts)} hint={accounts.collection} />
          <KpiCard label="Seats in use" value={`${accounts.utilization}%`} hint={`${fmt(accounts.used)} of ${fmt(accounts.seats)} seats`} />
          <KpiCard label="Accounts under 40% use" value={fmt(accounts.lowUtilCount)} status={accounts.lowUtilCount ? "bad" : "good"} hint={`${fmt(accounts.lowUtilSeats)} seats`} />
          <KpiCard label="Inactive accounts" value={fmt(accounts.inactiveCount)} status={accounts.inactiveCount ? "bad" : "good"} hint={`${fmt(accounts.inactiveSeats)} seats`} />
        </div>
      )}
      {accounts?.lowest.length > 0 && (
        <ChartCard title="Lowest seat use among active accounts">
          <Table head={["Account", "Seats", "In use", "Use %"]}>
            {accounts.lowest.map((a) => <tr key={a.account}><Td>{a.account}</Td><Td>{fmt(a.seats)}</Td><Td>{fmt(a.used)}</Td><Td bad={a.util < 40}>{a.util}%</Td></tr>)}
          </Table>
        </ChartCard>
      )}

      <details className="card p-6 text-sm">
        <summary className="cursor-pointer font-medium">How these numbers are calculated</summary>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-400">
          <li>Only totals are shown. No individual user or record is identified.</li>
          <li>Active users are counted from <code>{b.sources.userField}</code> across: {b.sources.activity.map((a) => a.name).join(", ")}.</li>
          {b.caveats.map((c, i) => <li key={i}>{c}</li>)}
        </ul>
      </details>
    </div>
  );
}
