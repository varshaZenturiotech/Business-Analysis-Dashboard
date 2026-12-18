import { fmt } from './api.js';

// Turns a time series into plain-language findings (all numbers computed, nothing invented)
export function seriesInsights(series, interval) {
  if (series.length < 2) return [];
  const out = [];
  const label = (p) => new Date(p).toISOString().slice(0, interval === 'month' ? 7 : 10);
  const first = series[0], last = series.at(-1), prev = series.at(-2);

  if (prev.value) {
    const pct = ((last.value - prev.value) / prev.value) * 100;
    out.push(`Latest ${interval} (${label(last.period)}): ${fmt(last.value)} vs ${fmt(prev.value)} the ${interval} before (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%). The latest period may be incomplete.`);
  }
  const peak = series.reduce((a, b) => (b.value > a.value ? b : a));
  out.push(`Peak: ${fmt(peak.value)} in ${label(peak.period)}.`);

  if (first.value) {
    const pct = ((last.value - first.value) / first.value) * 100;
    out.push(`Overall change from ${label(first.period)} (${fmt(first.value)}) to ${label(last.period)} (${fmt(last.value)}): ${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%.`);
  }
  // Anomalies: |z| > 3 across periods
  const vals = series.map((s) => s.value);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
  if (sd > 0) {
    const odd = series.filter((s) => Math.abs((s.value - mean) / sd) > 3);
    if (odd.length) out.push(`Anomalies (|z| > 3): ${odd.map((s) => `${label(s.period)} (${fmt(s.value)})`).join(', ')}. Check for campaigns, outages or bad data.`);
  }
  const zeros = series.filter((s) => s.value === 0).length;
  if (zeros) out.push(`${zeros} period(s) with zero activity.`);
  return out;
}

export function qualityInsights(profile) {
  const out = [];
  if (!profile.count) return [profile.rawCount ? `All ${fmt(profile.rawCount)} records were excluded by the current rules.` : 'Collection is empty.'];
  if (profile.excludedPct >= 20) out.push(`${profile.excludedPct}% of records (${fmt(profile.excluded)}) are internal/test data under the current rules. Raw totals would overstate real usage.`);
  const bad = profile.fields.filter((f) => f.path !== '_id' && f.missingPct >= 20);
  if (bad.length) out.push(`${bad.length} field(s) are missing in 20%+ of records: ${bad.slice(0, 6).map((f) => `${f.path} (${f.missingPct}%)`).join(', ')}.`);
  const mixed = profile.fields.filter((f) => f.mixedTypes);
  if (mixed.length) out.push(`Mixed data types in: ${mixed.slice(0, 6).map((f) => f.path).join(', ')}. This breaks aggregations, so normalise before analysis.`);
  if (profile.completeness !== null) out.push(`Estimated completeness: ${profile.completeness}% (sample of ${fmt(profile.sampled)} records).`);
  return out;
}
