import { useEffect, useRef, useState } from 'react';
import { apiBlob } from './api.js';

export default function Report({ pid, productName, exclude }) {
  const [scope, setScope] = useState('product'); // 'product' | 'all'
  const [top, setTop] = useState('5');
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const last = useRef('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setErr('');
    const req = scope === 'all'
      ? apiBlob('/report.pdf', { exclude })
      : apiBlob(`/products/${pid}/report.pdf`, { exclude, top });
    req.then((blob) => {
      if (cancelled) return;
      if (last.current) URL.revokeObjectURL(last.current);
      last.current = URL.createObjectURL(blob);
      setUrl(last.current);
    }).catch((e) => !cancelled && setErr(e.message)).finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [scope, top, pid, exclude]);

  useEffect(() => () => last.current && URL.revokeObjectURL(last.current), []);

  const filename = `${scope === 'all' ? 'all-products-comparison' : pid + '-business-analysis'}-${new Date().toISOString().slice(0, 10)}.pdf`;

  return (
    <div>
      <div className="head">
        <h1>Business Analysis Report</h1>
        <div className="no-print actions">
          <a className={'btn' + (!url || loading ? ' disabled' : '')} href={url || undefined} download={filename}>Download PDF</a>
          <a className={'btn ghost' + (!url || loading ? ' disabled' : '')} href={url || undefined} target="_blank" rel="noreferrer">Open in new tab</a>
        </div>
      </div>

      <div className="controls">
        <label>Report for
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="product">{productName} (detailed)</option>
            <option value="all">All products (comparison)</option>
          </select>
        </label>
        {scope === 'product' && (
          <label>Trend sections
            <select value={top} onChange={(e) => setTop(e.target.value)}>
              <option value="0">none</option><option value="3">top 3 collections</option><option value="5">top 5 collections</option><option value="8">top 8 collections</option>
            </select>
          </label>
        )}
      </div>
      <p className="muted">The report follows the product and the internal/test exclusions selected in the sidebar. Change them and the preview refreshes.</p>

      {err && <div className="error">Could not generate the report: {err}</div>}
      {loading && <p className="muted">Generating report from live data, this can take a minute...</p>}
      {url && !err && (
        <iframe title="Report preview" src={url} className={'preview' + (loading ? ' dim' : '')} />
      )}
      {url && !loading && <p className="muted small-note">If the preview is blank (some phone browsers can't show PDFs inline), use Download PDF.</p>}
    </div>
  );
}
