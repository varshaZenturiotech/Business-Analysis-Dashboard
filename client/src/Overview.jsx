import { BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Legend } from 'recharts';
import { fmt, fmtDate } from './api.js';
import Banner from './Banner.jsx';

export default function Overview({ data, enabled, rules, onOpen }) {
  const rows = [...data.collections].sort((a, b) => b.count - a.count);
  const top = rows.slice(0, 15).map((c) => ({ name: c.name, 'Real data': c.count, Excluded: c.excluded }));
  const weak = rows.filter((c) => c.completeness !== null && c.completeness < 80 && c.count > 0);
  const noisy = rows.filter((c) => c.excludedPct >= 20).sort((a, b) => b.excludedPct - a.excludedPct);

  return (
    <div>
      <div className="head">
        <h1>{data.name}: overview</h1>
        <button className="no-print" onClick={() => window.print()}>Print / Save as PDF</button>
      </div>
      <Banner raw={data.totalRaw} included={data.totalRecords} rules={rules} enabled={enabled} />

      <div className="kpis">
        <div className="kpi"><span>Collections</span><b>{fmt(data.collectionCount)}</b></div>
        <div className="kpi"><span>Records analysed</span><b>{fmt(data.totalRecords)}</b></div>
        <div className="kpi"><span>Excluded (internal/test)</span><b>{data.excludedPct}%</b></div>
        <div className="kpi"><span>Avg completeness</span><b>{data.avgCompleteness ?? '-'}%</b></div>
        <div className="kpi"><span>Empty collections</span><b>{data.emptyCollections}</b></div>
      </div>

      <section className="card">
        <h3>Top 15 collections: real vs excluded records</h3>
        <ResponsiveContainer width="100%" height={400}>
          <BarChart data={top} layout="vertical" margin={{ left: 120 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis type="number" />
            <YAxis type="category" dataKey="name" width={140} />
            <Tooltip formatter={(v) => fmt(v)} /><Legend />
            <Bar dataKey="Real data" stackId="a" fill="#2E7D5B" />
            <Bar dataKey="Excluded" stackId="a" fill="#C0392B" />
          </BarChart>
        </ResponsiveContainer>
      </section>

      {(noisy.length > 0 || weak.length > 0) && (
        <section className="card">
          <h3>Watch-list</h3>
          {noisy.length > 0 && <p><b>High internal/test share (20%+):</b> {noisy.map((c) => `${c.name} (${c.excludedPct}%)`).join(', ')}</p>}
          {weak.length > 0 && <p><b>Completeness under 80%:</b> {weak.map((c) => `${c.name} (${c.completeness}%)`).join(', ')}</p>}
        </section>
      )}

      <section className="card">
        <h3>All collections in {data.name}</h3>
        <table>
          <thead><tr><th>Collection</th><th>Analysed</th><th>Total</th><th>Excluded %</th><th>Completeness</th><th>From</th><th>To</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.name} onClick={() => onOpen(c.name)} className="click">
                <td>{c.name}</td><td>{fmt(c.count)}</td><td>{fmt(c.rawCount)}</td>
                <td className={c.excludedPct >= 20 ? 'bad' : ''}>{c.excludedPct}%</td>
                <td className={c.completeness !== null && c.completeness < 80 ? 'bad' : ''}>{c.completeness ?? '-'}{c.completeness !== null && '%'}</td>
                <td>{fmtDate(c.minDate)}</td><td>{fmtDate(c.maxDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <p className="muted">No collections matched this product. Check <code>collections</code> in server/config/products.json.</p>}
      </section>
    </div>
  );
}
