import { useEffect, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell, Legend } from 'recharts';
import { api, fmt, fmtDate } from './api.js';
import { seriesInsights, qualityInsights } from './insights.js';

const COLORS = ['#2E7D5B', '#C0392B', '#2F5D8A', '#E67E22', '#8E44AD', '#7F8C8D', '#16A085', '#D4AC0D'];

export default function CollectionView({ pid, name, exclude, productName }) {
  const base = `/products/${pid}/collections/${encodeURIComponent(name)}`;
  const [profile, setProfile] = useState(null);
  const [err, setErr] = useState('');
  const [dateField, setDateField] = useState('');
  const [interval, setIntervalUnit] = useState('month');
  const [metric, setMetric] = useState('count');
  const [valueField, setValueField] = useState('');
  const [distField, setDistField] = useState('');
  const [series, setSeries] = useState([]);
  const [dist, setDist] = useState([]);

  useEffect(() => {
    api(`${base}/profile`, { exclude }).then((p) => {
      setProfile(p);
      setDateField(p.dateField || '');
      setValueField(p.fields.find((f) => f.type === 'number' && !f.sensitive)?.path || '');
      setDistField(p.fields.find((f) => f.type === 'string' && !f.sensitive && f.distinctSample >= 2 && f.distinctSample <= 20)?.path || '');
    }).catch((e) => setErr(e.message));
  }, [base, exclude]);

  useEffect(() => {
    if (!profile || !dateField || (metric !== 'count' && !valueField)) { setSeries([]); return; }
    api(`${base}/timeseries`, { dateField, interval, metric, valueField, exclude }).then(setSeries).catch((e) => setErr(e.message));
  }, [profile, dateField, interval, metric, valueField, base, exclude]);

  useEffect(() => {
    if (!distField) { setDist([]); return; }
    api(`${base}/distribution`, { field: distField, limit: 8, exclude }).then(setDist).catch((e) => setErr(e.message));
  }, [distField, base, exclude]);

  if (err) return <div className="error">{err}</div>;
  if (!profile) return <p className="muted">Loading {name}...</p>;

  const dateFields = profile.fields.filter((f) => f.type === 'date' && !f.sensitive);
  const numFields = profile.fields.filter((f) => f.type === 'number' && !f.sensitive);
  const catFields = profile.fields.filter((f) => !f.sensitive && f.path !== '_id' && ['string', 'boolean', 'number'].includes(f.type));
  const data = series.map((s) => ({ ...s, label: new Date(s.period).toISOString().slice(0, interval === 'month' ? 7 : 10) }));
  const insights = [...qualityInsights(profile), ...seriesInsights(series, interval)];

  return (
    <div>
      <div className="head">
        <h1>{productName}: {name}</h1>
        <button className="no-print" onClick={() => window.print()}>Print / Save as PDF</button>
      </div>

      <div className="kpis">
        <div className="kpi"><span>Records analysed</span><b>{fmt(profile.count)}</b></div>
        <div className="kpi"><span>Excluded</span><b>{fmt(profile.excluded)} ({profile.excludedPct}%)</b></div>
        <div className="kpi"><span>Fields</span><b>{profile.fields.length}</b></div>
        <div className="kpi"><span>Completeness</span><b>{profile.completeness ?? '-'}%</b></div>
        <div className="kpi"><span>Period</span><b className="small">{fmtDate(profile.minDate)} to {fmtDate(profile.maxDate)}</b></div>
      </div>

      <section className="card">
        <h3>Internal / test data check</h3>
        <table>
          <thead><tr><th>Rule</th><th>Records matched</th><th>Status</th></tr></thead>
          <tbody>
            {profile.exclusions.map((x) => (
              <tr key={x.id}>
                <td>{x.label}</td>
                <td>{x.applies ? fmt(x.matched) : 'n/a'}</td>
                <td>{!x.applies ? 'no matching field in this collection' : x.enabled ? 'excluded' : 'included'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Counts are per rule on all records; a record can match several rules, so they may overlap.</p>
      </section>

      <section className="card">
        <h3>Key findings</h3>
        {insights.length ? <ul>{insights.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="muted">Not enough data for findings.</p>}
      </section>

      <section className="card">
        <h3>Trend</h3>
        <div className="controls no-print">
          <label>Date field
            <select value={dateField} onChange={(e) => setDateField(e.target.value)}>
              <option value="">none</option>
              {dateFields.map((f) => <option key={f.path}>{f.path}</option>)}
            </select>
          </label>
          <label>Interval
            <select value={interval} onChange={(e) => setIntervalUnit(e.target.value)}>
              <option>day</option><option>week</option><option>month</option>
            </select>
          </label>
          <label>Metric
            <select value={metric} onChange={(e) => setMetric(e.target.value)}>
              <option value="count">count of records</option><option value="sum">sum</option><option value="avg">average</option>
            </select>
          </label>
          {metric !== 'count' && (
            <label>Value field
              <select value={valueField} onChange={(e) => setValueField(e.target.value)}>
                {numFields.map((f) => <option key={f.path}>{f.path}</option>)}
              </select>
            </label>
          )}
        </div>
        {data.length ? (
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={data}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="label" /><YAxis /><Tooltip formatter={(v) => fmt(v)} />
              <Line type="monotone" dataKey="value" stroke="#2F5D8A" strokeWidth={2} dot />
            </LineChart>
          </ResponsiveContainer>
        ) : <p className="muted">No date field available for a trend.</p>}
      </section>

      <section className="card">
        <h3>Distribution</h3>
        <div className="controls no-print">
          <label>Field
            <select value={distField} onChange={(e) => setDistField(e.target.value)}>
              <option value="">none</option>
              {catFields.map((f) => <option key={f.path}>{f.path}</option>)}
            </select>
          </label>
        </div>
        {dist.length ? (
          <div className="two">
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie data={dist} dataKey="count" nameKey="label" innerRadius={55} outerRadius={105}>
                  {dist.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v) => fmt(v)} /><Legend />
              </PieChart>
            </ResponsiveContainer>
            <table>
              <thead><tr><th>Value</th><th>Count</th><th>Share (of top values)</th></tr></thead>
              <tbody>{dist.map((d) => <tr key={d.label}><td>{d.label}</td><td>{fmt(d.count)}</td><td>{d.pct}%</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="muted">Pick a field to see its breakdown.</p>}
      </section>

      <section className="card">
        <h3>Field quality</h3>
        <table>
          <thead><tr><th>Field</th><th>Type</th><th>Missing %</th><th>Note</th></tr></thead>
          <tbody>
            {profile.fields.map((f) => (
              <tr key={f.path}>
                <td>{f.path}</td><td>{f.type}</td>
                <td className={f.missingPct >= 20 ? 'bad' : ''}>{f.missingPct}%</td>
                <td>{f.sensitive ? 'masked (sensitive)' : f.mixedTypes ? 'mixed types' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
