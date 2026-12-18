import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api.js";
import { useApp } from "../store/index.js";

export function useConfig() {
  const [cfg, setCfg] = useState(null);
  const [err, setErr] = useState("");
  const version = useApp((s) => s.configVersion);
  useEffect(() => {
    api("/config").then((c) => {
      setCfg(c);
      const { selectedProduct, setProduct, enabledRules, setEnabledRules } = useApp.getState();
      if (!c.products.some((p) => p.id === selectedProduct)) setProduct(c.products[0]?.id || "");
      const valid = (enabledRules || []).filter((id) => c.rules.some((r) => r.id === id));
      setEnabledRules(enabledRules === null ? c.rules.filter((r) => r.default).map((r) => r.id) : valid);
    }).catch((e) => setErr(e.message));
  }, [version]);
  return { cfg, err };
}

// Comma-separated rule ids sent to the API: master switch off = no exclusions
export function useExclude() {
  const { excludeTestData, enabledRules } = useApp();
  return useMemo(() => (excludeTestData ? [...(enabledRules || [])].sort().join(",") : ""), [excludeTestData, enabledRules]);
}

// Re-fetches whenever the product or any exclusion changes
export function useOverview(cfg, exclude) {
  const selectedProduct = useApp((s) => s.selectedProduct);
  const ready = useApp((s) => s.enabledRules !== null);
  const [state, setState] = useState({ data: null, trend: null, err: "", loading: true });

  useEffect(() => {
    if (!cfg || !selectedProduct || !ready) return;
    let live = true;
    setState({ data: null, trend: null, err: "", loading: true });
    (async () => {
      try {
        const data = await api(`/products/${selectedProduct}/overview`, { exclude });
        if (!live) return;
        setState({ data, trend: null, err: "", loading: false });
        const top = [...data.collections].sort((a, b) => b.count - a.count)[0];
        if (!top) return;
        const base = `/products/${selectedProduct}/collections/${encodeURIComponent(top.name)}`;
        const prof = await api(`${base}/profile`, { exclude });
        if (!prof.dateField) return;
        const s = await api(`${base}/timeseries`, { dateField: prof.dateField, interval: "month", metric: "count", exclude });
        if (!live || s.length < 2) return;
        const [prev, last] = s.slice(-2);
        setState((st) => ({ ...st, trend: { collection: top.name, last: last.value, prev: prev.value, pct: prev.value ? ((last.value - prev.value) / prev.value) * 100 : null } }));
      } catch (e) { if (live) setState({ data: null, trend: null, err: e.message, loading: false }); }
    })();
    return () => { live = false; };
  }, [cfg, selectedProduct, exclude, ready]);

  return state;
}
