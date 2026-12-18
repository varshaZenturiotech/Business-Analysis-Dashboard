import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import Overview from './Overview.jsx';
import Compare from './Compare.jsx';
import CollectionView from './CollectionView.jsx';
import Report from './Report.jsx';

export default function App() {
  const [cfg, setCfg] = useState(null);
  const [pid, setPid] = useState('');
  const [enabled, setEnabled] = useState([]);
  const [view, setView] = useState({ type: 'overview' });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    api('/config').then((c) => {
      setCfg(c);
      setPid(c.products[0]?.id || '');
      setEnabled(c.rules.filter((r) => r.default).map((r) => r.id));
    }).catch((e) => setErr(e.message));
  }, []);

  const exclude = useMemo(() => [...enabled].sort().join(','), [enabled]);

  useEffect(() => {
    if (!pid) return;
    setData(null); setErr('');
    api(`/products/${pid}/overview`, { exclude }).then(setData).catch((e) => setErr(e.message));
  }, [pid, exclude]);

  const toggle = (id) => setEnabled((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const changeProduct = (id) => { setPid(id); setView({ type: 'overview' }); };
  const list = (data?.collections || []).filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  const productName = cfg?.products.find((p) => p.id === pid)?.name;

  return (
    <div className="layout">
      <aside className="sidebar no-print">
        <h2>Business Analysis</h2>
        <label className="side-label">Product</label>
        <select value={pid} onChange={(e) => changeProduct(e.target.value)}>
          {cfg?.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>

        <label className="side-label">Exclude from analysis</label>
        <div className="rules">
          {cfg?.rules.map((r) => (
            <label key={r.id} title={r.description} className="rule">
              <input type="checkbox" checked={enabled.includes(r.id)} onChange={() => toggle(r.id)} />
              {r.label}
            </label>
          ))}
        </div>

        <button className={view.type === 'report' ? 'nav active report' : 'nav report'} onClick={() => setView({ type: 'report' })}>Report: preview and PDF</button>
        <button className={view.type === 'overview' ? 'nav active' : 'nav'} onClick={() => setView({ type: 'overview' })}>Product overview</button>
        <button className={view.type === 'compare' ? 'nav active' : 'nav'} onClick={() => setView({ type: 'compare' })}>Compare all products</button>
        <input placeholder="Search collections..." value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="navlist">
          {list.map((c) => (
            <button key={c.name} className={view.name === c.name ? 'nav active' : 'nav'} onClick={() => setView({ type: 'collection', name: c.name })}>
              {c.name}<span className="muted">{c.count.toLocaleString('en-IN')}</span>
            </button>
          ))}
        </div>
      </aside>

      <main className="main">
        {cfg?.demo && <div className="demo-ribbon no-print">DEMO MODE: all numbers on screen are dummy data, not real records.</div>}
        {err && <div className="error">Could not load data: {err}</div>}
        {view.type === 'report' && pid && <Report pid={pid} productName={productName} exclude={exclude} />}
        {view.type === 'compare' && cfg && <Compare exclude={exclude} rules={cfg.rules} enabled={enabled} />}
        {view.type !== 'compare' && view.type !== 'report' && !data && !err && <p className="muted">Analysing {productName || 'product'}, this can take a minute on first load...</p>}
        {view.type === 'overview' && data && <Overview data={data} enabled={enabled} rules={cfg.rules} onOpen={(n) => setView({ type: 'collection', name: n })} />}
        {view.type === 'collection' && data && <CollectionView key={`${pid}|${view.name}|${exclude}`} pid={pid} name={view.name} exclude={exclude} productName={productName} />}
      </main>
    </div>
  );
}
