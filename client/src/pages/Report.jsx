import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { apiBlob } from "../lib/api.js";
import { useApp } from "../store/index.js";
import { Field } from "../components/dashboard/Table.jsx";

export default function Report() {
  const { cfg, exclude } = useOutletContext();
  const pid = useApp((s) => s.selectedProduct);
  const productName = cfg.products.find((p) => p.id === pid)?.name;
  const [scope, setScope] = useState("product");
  const [top, setTop] = useState("5");
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const last = useRef("");

  useEffect(() => {
    let off = false;
    setLoading(true); setErr("");
    (scope === "all" ? apiBlob("/report.pdf", { exclude }) : apiBlob(`/products/${pid}/report.pdf`, { exclude, top }))
      .then((b) => { if (off) return; if (last.current) URL.revokeObjectURL(last.current); last.current = URL.createObjectURL(b); setUrl(last.current); })
      .catch((e) => !off && setErr(e.message)).finally(() => !off && setLoading(false));
    return () => { off = true; };
  }, [scope, top, pid, exclude]);
  useEffect(() => () => last.current && URL.revokeObjectURL(last.current), []);

  const file = `${scope === "all" ? "all-products-comparison" : pid + "-business-analysis"}-${new Date().toISOString().slice(0, 10)}.pdf`;
  const off = !url || loading;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl">Business analysis report</h1>
        <div className="flex gap-2">
          <a className={`btn-primary ${off ? "pointer-events-none opacity-60" : ""}`} href={url || undefined} download={file}>Download PDF</a>
          <a className={`btn-ghost ${off ? "pointer-events-none opacity-60" : ""}`} href={url || undefined} target="_blank" rel="noreferrer">Open in new tab</a>
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <Field label="Report for"><select className="input w-auto" value={scope} onChange={(e) => setScope(e.target.value)}><option value="product">{productName} (detailed)</option><option value="all">All products (comparison)</option></select></Field>
        {scope === "product" && <Field label="Trend sections"><select className="input w-auto" value={top} onChange={(e) => setTop(e.target.value)}><option value="0">None</option><option value="3">Top 3 collections</option><option value="5">Top 5 collections</option><option value="8">Top 8 collections</option></select></Field>}
      </div>
      <p className="text-sm text-slate-500">The report follows the product and exclusion rules selected above. Change them and the preview refreshes.</p>
      {err && <p role="alert" className="rounded-lg bg-rose-500/10 px-4 py-3 text-sm text-rose-500">Could not generate the report: {err}</p>}
      {loading && <p className="text-sm text-slate-500">Generating report. This can take a minute.</p>}
      {url && !err && <iframe title="Report preview" src={url} className={`h-[75vh] w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800 ${loading ? "opacity-40" : ""}`} />}
      {url && !loading && <p className="text-xs text-slate-500">If the preview is blank (some phone browsers cannot show PDFs inline), use Download PDF.</p>}
    </div>
  );
}
