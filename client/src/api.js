export async function api(path, params) {
  const qs = params
    ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''))
    : '';
  const key = import.meta.env.VITE_API_KEY;
  const r = await fetch('/api' + path + qs, { headers: key ? { 'x-api-key': key } : {} });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
}
export const fmt = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('en-IN'));
export const fmtDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '-');

// Fetch a binary file (PDF) with the same API-key header
export async function apiBlob(path, params) {
  const qs = params
    ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''))
    : '';
  const key = import.meta.env.VITE_API_KEY;
  const r = await fetch('/api' + path + qs, { headers: key ? { 'x-api-key': key } : {} });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.blob();
}
