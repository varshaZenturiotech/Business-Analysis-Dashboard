import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, del, fmt, post, uploadFile } from "../lib/api.js";
import { useApp } from "../store/index.js";

const MAX_MB = 100; // the server enforces this too
const FORMATS = [
  { id: "json", label: "JSON", use: "MongoDB collection exports", accept: [".json"] },
  { id: "ndjson", label: "NDJSON", use: "Large collections, one document per line", accept: [".ndjson", ".jsonl"] },
  { id: "csv", label: "CSV", use: "Structured tables and business data", accept: [".csv"] },
  { id: "xlsx", label: "XLSX", use: "Excel-based business datasets", accept: [".xlsx"] },
  { id: "zip", label: "ZIP", use: "Multiple collections exported together", accept: [".zip"] },
];
const fieldCls = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900";
const labelCls = "mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500";
const size = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function Import() {
  const nav = useNavigate();
  const { setProduct, bumpConfig } = useApp();
  const [source, setSource] = useState("upload");
  const [format, setFormat] = useState("json");
  const [name, setName] = useState("");
  const [file, setFile] = useState(null);
  const [drag, setDrag] = useState(false);
  const [pct, setPct] = useState(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null); // { product, summary }
  const [mapping, setMapping] = useState(null);
  const [mapMsg, setMapMsg] = useState("");
  const [mine, setMine] = useState([]);
  const input = useRef(null);
  const fmtInfo = FORMATS.find((f) => f.id === format);

  const loadMine = useCallback(() => api("/uploads").then(setMine).catch(() => {}), []);
  useEffect(() => { loadMine(); }, [loadMine]);

  const pick = (f) => {
    setError("");
    if (!f) return;
    const ext = "." + f.name.split(".").pop().toLowerCase();
    if (!fmtInfo.accept.includes(ext)) return setError(`This is a ${fmtInfo.label} import: choose a ${fmtInfo.accept.join(" / ")} file, or pick the matching format above.`);
    if (f.size > MAX_MB * 1048576) return setError(`File is larger than ${MAX_MB} MB.`);
    setFile(f);
    if (!name) setName(f.name.replace(/\.[^.]+$/, ""));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!file) return;
    setError(""); setResult(null); setMapping(null); setMapMsg(""); setPct(0);
    const fd = new FormData();
    fd.append("productName", name || file.name);
    fd.append("file", file); // keep the file last so text fields are parsed first
    try {
      const r = await uploadFile("/upload", fd, setPct);
      setResult(r);
      setProduct(r.product.id);
      bumpConfig(); // make the new dataset appear in the product switcher
      setMapping(await api(`/products/${r.product.id}/mapping`));
      setFile(null);
      loadMine();
    } catch (err) { setError(err.message); }
    setPct(null);
  };

  const saveMapping = async () => {
    try { await post(`/products/${result.product.id}/mapping`, mapping); setMapMsg("Mapping saved. The dashboard will use these fields."); }
    catch (err) { setMapMsg(err.message); }
  };

  const remove = async (id) => {
    await del(`/products/${id}`);
    if (result?.product.id === id) { setResult(null); setMapping(null); }
    bumpConfig(); loadMine();
  };

  const collections = result?.summary.collections.map((c) => c.name) || [];
  const toggleActivity = (n) => setMapping((m) => ({ ...m, activityCollections: m.activityCollections?.includes(n) ? m.activityCollections.filter((x) => x !== n) : [...(m.activityCollections || []), n] }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Business data import</h1>
        <p className="mt-1 text-sm text-slate-500">Analyse exported data files with the same business insights and PDF report as a live database.</p>
      </div>

      <div className="card space-y-5 p-6">
        <div>
          <span className={labelCls}>Data source</span>
          <div className="space-y-1 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={source === "upload"} onChange={() => setSource("upload")} /> Upload raw data files</label>
            <label className="flex items-center gap-2"><input type="radio" checked={source === "mongo"} onChange={() => setSource("mongo")} /> Connect to MongoDB</label>
          </div>
        </div>

        {source === "mongo" ? (
          <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            Live MongoDB products are configured on the server in <code>config/products.json</code> (connection strings stay in <code>.env</code>, never in the browser). Pick one with the product switcher at the top of any page.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-5">
            <div>
              <span className={labelCls}>Import format</span>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {FORMATS.map((f) => (
                  <label key={f.id} className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${format === f.id ? "border-indigo-500 bg-indigo-500/5" : "border-slate-200 dark:border-slate-700"}`}>
                    <input type="radio" name="format" checked={format === f.id} onChange={() => { setFormat(f.id); setFile(null); setError(""); }} />
                    <span><span className="font-medium">{f.label}</span><br /><span className="text-xs text-slate-500">{f.use}</span></span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className={labelCls} htmlFor="dsname">Dataset name</label>
              <input id="dsname" className={fieldCls} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. SereinSoul export, Oct 2026" />
            </div>

            <div
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
              onClick={() => input.current?.click()} role="button" tabIndex={0}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
              className={`cursor-pointer rounded-xl border-2 border-dashed p-8 text-center ${drag ? "border-indigo-500 bg-indigo-500/5" : "border-slate-300 dark:border-slate-700"}`}>
              <input ref={input} type="file" hidden accept={fmtInfo.accept.join(",")} onChange={(e) => { pick(e.target.files[0]); e.target.value = ""; }} />
              <p className="font-medium">{file ? file.name : "Upload data files"}</p>
              <p className="mt-1 text-xs text-slate-500">{file ? size(file.size) : `Drop a ${fmtInfo.accept.join(" / ")} file here or click to browse. Up to ${MAX_MB} MB.`}</p>
              {format === "zip" && !file && <p className="mt-1 text-xs text-slate-500">Each .json, .ndjson, .csv or .xlsx inside the ZIP becomes one collection.</p>}
            </div>

            {pct !== null && (
              <div aria-live="polite">
                <div className="h-2 overflow-hidden rounded bg-slate-200 dark:bg-slate-700"><div className="h-full bg-indigo-500 transition-all" style={{ width: `${pct}%` }} /></div>
                <p className="mt-1 text-xs text-slate-500">{pct < 100 ? `Uploading ${pct}%` : "Reading and validating the data..."}</p>
              </div>
            )}
            {error && <p role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
            <button className="btn-primary" disabled={!file || pct !== null}>{pct !== null ? "Importing..." : "Import and analyse"}</button>
          </form>
        )}
      </div>

      {result && (
        <div className="card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Imported "{result.product.name}"</h2>
            <button className="btn-primary" onClick={() => nav("/")}>View business insights</button>
          </div>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1">Collection</th><th className="py-1 text-right">Records</th></tr></thead>
            <tbody>{result.summary.collections.map((c) => <tr key={c.name} className="border-t border-slate-100 dark:border-slate-800"><td className="py-1.5">{c.name}</td><td className="py-1.5 text-right">{fmt(c.rows)}</td></tr>)}</tbody>
          </table>
          {result.summary.skipped.length > 0 && (
            <p className="text-xs text-slate-500">Skipped: {result.summary.skipped.map((s) => `${s.file} (${s.reason})`).join(", ")}</p>
          )}
        </div>
      )}

      {mapping && (
        <div className="card space-y-4 p-6">
          <div>
            <h2 className="text-lg font-semibold">Check how your data maps to the analysis</h2>
            <p className="mt-1 text-sm text-slate-500">We guessed these from your file names and fields. Fix anything that looks wrong, then save.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={labelCls}>Signup collection</label>
              <select className={fieldCls} value={mapping.signupCollection || ""} onChange={(e) => setMapping({ ...mapping, signupCollection: e.target.value || undefined })}>
                <option value="">(none)</option>{collections.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Signup user field</label>
              <input className={fieldCls} value={mapping.signupUserField || ""} onChange={(e) => setMapping({ ...mapping, signupUserField: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Activity user field</label>
              <input className={fieldCls} value={mapping.activityUserField || ""} onChange={(e) => setMapping({ ...mapping, activityUserField: e.target.value })} />
            </div>
          </div>
          <div>
            <span className={labelCls}>Activity collections</span>
            <div className="flex flex-wrap gap-3 text-sm">
              {collections.map((c) => <label key={c} className="flex items-center gap-1.5"><input type="checkbox" checked={!!mapping.activityCollections?.includes(c)} onChange={() => toggleActivity(c)} />{c}</label>)}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button className="btn-primary" onClick={saveMapping}>Save mapping</button>
            {mapMsg && <span className="text-sm text-slate-600 dark:text-slate-300" aria-live="polite">{mapMsg}</span>}
          </div>
        </div>
      )}

      {mine.length > 0 && (
        <div className="card p-6">
          <h2 className="mb-1 text-lg font-semibold">Your uploaded datasets</h2>
          <p className="mb-3 text-xs text-slate-500">Private to you and kept in server memory. They are removed automatically after {mine[0].expiresInHours} hours or when the server restarts.</p>
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {mine.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 py-2">
                <span className="truncate">{p.name} <span className="text-xs text-slate-500">{new Date(p.dateUploaded).toLocaleString()}</span></span>
                <span className="flex shrink-0 gap-2">
                  <button className="btn-ghost" onClick={() => { setProduct(p.id); nav("/"); }}>Open</button>
                  <button className="btn-ghost" onClick={() => remove(p.id)}>Delete</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
