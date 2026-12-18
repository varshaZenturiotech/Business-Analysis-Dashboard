import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Legend } from 'recharts';
import { api, fmt } from './api.js';
import Banner from './Banner.jsx';

export default function Compare({ exclude, rules, enabled }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setRows(null);
    api('/compare', { exclude }).then(setRows).catch((e) => setErr(e.message));
  }, [exclude]);

  if (err) return <div className="error">{err}</div>;
  if (!rows) return <p className="muted">Comparing all products...</p>;

  const raw = rows.reduce((a, r) => a + r.totalRaw, 0);
  const inc = rows.reduce((a, r) => a + r.totalRecords, 0);
  const records = rows.map((r) => ({ name: r.name, 'Real data': r.totalRecords, Excluded: r.excluded }));
  const quality = rows.map((r) => ({ name: r.name, Completeness: r.avgCompleteness ?? 0 }));

  return (
    <div>
      <div className="head">
        <h1>Product comparison</h1>
        <button className="no-print" onClick={() => window.print()}>Print / Save as PDF</button>
      </div>
      <Banner raw={raw} included={inc} rules={rules} enabled={enabled} />

      <section className="card">
        <h3>Records per product: real vs excluded</h3>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={records}>
            <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis />
            <Tooltip formatter={(v) => fmt(v)} /><Legend />
            <Bar dataKey="Real data" stackId="a" fill="#2E7D5B" />
            <Bar dataKey="Excluded" stackId="a" fill="#C0392B" />
          </BarChart>
        </ResponsiveContainer>
      </section>

      <section className="card">
        <h3>Average data completeness (%)</h3>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={quality}>
            <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" /><YAxis domain={[0, 100]} />
            <Tooltip /><Bar dataKey="Completeness" fill="#2F5D8A" />
          </BarChart>
        </ResponsiveContainer>
      </section>

      <section className="card">
        <h3>Summary</h3>
        <table>
          <thead><tr><th>Product</th><th>Collections</th><th>Real records</th><th>Total</th><th>Excluded %</th><th>Completeness</th><th>Empty collections</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td><td>{r.collectionCount}</td><td>{fmt(r.totalRecords)}</td><td>{fmt(r.totalRaw)}</td>
                <td className={r.excludedPct >= 20 ? 'bad' : ''}>{r.excludedPct}%</td><td>{r.avgCompleteness ?? '-'}%</td><td>{r.emptyCollections}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
