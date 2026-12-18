let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

const qs = (params) => (params ? "?" + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "")) : "");
const headers = (extra = {}) => { const key = import.meta.env.VITE_API_KEY; return { ...(key ? { "x-api-key": key } : {}), ...extra }; };

async function request(path, init, { silent401 = false } = {}) {
  const r = await fetch("/api" + path, { credentials: "same-origin", ...init });
  if (!r.ok) {
    if (r.status === 401 && !silent401) onUnauthorized(); // session expired: send user back to login
    throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  }
  return r.json();
}

export const api = (path, params) => request(path + qs(params), { headers: headers() });
export const post = (path, body, opts) => request(path, { method: "POST", headers: headers({ "content-type": "application/json" }), body: JSON.stringify(body || {}) }, opts);
export const del = (path) => request(path, { method: "DELETE", headers: headers() });
export const getQuiet = (path) => request(path, { headers: headers() }, { silent401: true });

export const fmt = (n) => (n === null || n === undefined ? "-" : Number(n).toLocaleString("en-IN"));
export const fmtDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "-");

// Binary download (PDF) with the same cookie + API-key handling
export async function apiBlob(path, params) {
  const r = await fetch("/api" + path + qs(params), { credentials: "same-origin", headers: headers() });
  if (!r.ok) {
    if (r.status === 401) onUnauthorized();
    throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  }
  return r.blob();
}

// Multipart upload with progress (fetch cannot report upload progress)
export function uploadFile(path, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", "/api" + path);
    x.withCredentials = true;
    const key = import.meta.env.VITE_API_KEY;
    if (key) x.setRequestHeader("x-api-key", key);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    x.onload = () => {
      let body = {};
      try { body = JSON.parse(x.responseText); } catch { /* non-JSON error page */ }
      if (x.status === 401) onUnauthorized();
      if (x.status >= 200 && x.status < 300) resolve(body);
      else reject(new Error(body.error || x.statusText || "Upload failed"));
    };
    x.onerror = () => reject(new Error("Network error while uploading"));
    x.send(formData);
  });
}
