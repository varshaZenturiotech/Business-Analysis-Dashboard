const fmt = (n) => Number(n).toLocaleString('en-IN');

// Plain-language findings from a [{label, value}] series (all numbers computed, none invented)
export function seriesInsights(points, unit = 'month') {
  if (points.length < 2) return [];
  const out = [];
  const first = points[0], last = points.at(-1), prev = points.at(-2);
  if (prev.value) {
    const pct = ((last.value - prev.value) / prev.value) * 100;
    out.push(`Latest ${unit} (${last.label}): ${fmt(last.value)} vs ${fmt(prev.value)} the ${unit} before (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%). The latest period may be incomplete.`);
  }
  const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
  out.push(`Peak: ${fmt(peak.value)} in ${peak.label}.`);
  if (first.value) {
    const pct = ((last.value - first.value) / first.value) * 100;
    out.push(`Change from ${first.label} (${fmt(first.value)}) to ${last.label} (${fmt(last.value)}): ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%.`);
  }
  const vals = points.map((p) => p.value);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
  if (sd > 0) {
    const odd = points.filter((p) => Math.abs((p.value - mean) / sd) > 3);
    if (odd.length) out.push(`Anomalies (|z| > 3): ${odd.map((p) => `${p.label} (${fmt(p.value)})`).join(', ')}. Check for campaigns, outages or bad data.`);
  }
  return out;
}
