import multer from 'multer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import AdmZip from 'adm-zip';
import csvParser from 'csv-parser';
import ExcelJS from 'exceljs';
import { MemoryDataSource } from './dataSource/memory.js';

// ---------- limits (override with env) ----------
export const LIMITS = {
  maxFileBytes: +process.env.UPLOAD_MAX_MB * 1024 * 1024 || 100 * 1024 * 1024,
  zipMaxEntries: 200,
  zipMaxUncompressedBytes: 500 * 1024 * 1024,
  maxRowsPerCollection: 500_000,
  maxUploadsPerUser: 5,
};
export const SUPPORTED = ['.json', '.ndjson', '.jsonl', '.csv', '.xlsx'];
const BUSINESS_KEYS = ['userField', 'activityUserField', 'signupUserField', 'signupCollection', 'activityCollections', 'segmentFields'];

const uploadDir = path.join(os.tmpdir(), 'bi-uploads');
fs.mkdirSync(uploadDir, { recursive: true });
const multerUpload = multer({ dest: uploadDir, limits: { fileSize: LIMITS.maxFileBytes, files: 1 } });

// Express middleware: turns multer errors (too large etc.) into clean 4xx responses
export const upload = (req, res, next) =>
  multerUpload.single('file')(req, res, (err) => {
    if (!err) return next();
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? `File is larger than ${Math.round(LIMITS.maxFileBytes / 1048576)} MB` : err.message });
  });

class UserError extends Error {}

// ---------- parsing ----------
// MongoDB Extended JSON ({"$oid"}, {"$date"}, {"$numberLong"}...) -> plain values the analytics can use
function revive(v) {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1) {
      const k = keys[0], x = v[k];
      if (k === '$oid') return String(x);
      if (k === '$date') { const d = new Date(x && typeof x === 'object' ? Number(x.$numberLong) : x); return isNaN(d) ? null : d; }
      if (['$numberInt', '$numberLong', '$numberDouble', '$numberDecimal'].includes(k)) return Number(x);
    }
    const out = {};
    for (const [key, val] of Object.entries(v)) out[key] = revive(val);
    return out;
  }
  return v;
}

const stripBom = (s) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
const asRows = (value, label) => {
  const arr = Array.isArray(value) ? value : [value];
  const bad = arr.findIndex((r) => r === null || typeof r !== 'object' || Array.isArray(r));
  if (bad !== -1) throw new UserError(`${label}: every record must be an object (problem at item ${bad + 1})`);
  return arr.map(revive);
};

// Each parser returns [{ name: <suffix or ''>, rows, coerceText }]
function parseJson(buf, label) {
  let data;
  try { data = JSON.parse(stripBom(buf.toString('utf8'))); } catch { throw new UserError(`${label}: not valid JSON (if it is one document per line, use .ndjson)`); }
  // {"users":[...], "events":[...]} -> several collections in one file
  if (data && !Array.isArray(data) && typeof data === 'object') {
    const arrays = Object.entries(data).filter(([, v]) => Array.isArray(v) && v.every((r) => r && typeof r === 'object'));
    if (arrays.length && arrays.length === Object.keys(data).length) return arrays.map(([name, rows]) => ({ name, rows: asRows(rows, label) }));
  }
  return [{ name: '', rows: asRows(data, label) }];
}

function parseNdjson(buf, label) {
  const rows = [];
  stripBom(buf.toString('utf8')).split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    try { rows.push(...asRows(JSON.parse(line), label)); } catch (e) {
      throw new UserError(e instanceof UserError ? e.message : `${label}: line ${i + 1} is not valid JSON`);
    }
  });
  return [{ name: '', rows }];
}

function parseCsv(buf, label) {
  return new Promise((resolve, reject) => {
    const rows = [];
    Readable.from([buf])
      .pipe(csvParser({ mapHeaders: ({ header }) => stripBom(header).trim() || null, skipLines: 0 }))
      .on('data', (r) => { if (rows.length < LIMITS.maxRowsPerCollection + 1) rows.push(r); })
      .on('end', () => resolve([{ name: '', rows, coerceText: true }]))
      .on('error', () => reject(new UserError(`${label}: could not read as CSV`)));
  });
}

const cellValue = (v) => {
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return cellValue(v.result);           // formula -> its value
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text;                          // hyperlink
    if ('error' in v) return null;
  }
  return v ?? null;
};

async function parseXlsx(buf, label) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw new UserError(`${label}: could not read as an Excel (.xlsx) file`); }
  const sheets = [];
  wb.eachSheet((ws) => {
    const header = [];
    ws.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => { header[col] = String(cellValue(cell.value) ?? '').trim(); });
    if (!header.some(Boolean)) return;
    const rows = [];
    ws.eachRow((row, n) => {
      if (n === 1 || rows.length > LIMITS.maxRowsPerCollection) return;
      const doc = {};
      header.forEach((h, col) => { if (h) { doc[h] = cellValue(row.getCell(col).value); } });
      if (Object.values(doc).some((v) => v !== null && v !== '')) rows.push(doc);
    });
    sheets.push({ name: ws.name, rows, coerceText: true });
  });
  return sheets;
}

const PARSERS = { '.json': parseJson, '.ndjson': parseNdjson, '.jsonl': parseNdjson, '.csv': parseCsv, '.xlsx': parseXlsx };
const safeName = (s) => String(s).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'data';

// ---------- build a MemoryDataSource from a file or a ZIP ----------
export async function buildDataSource(dbName, buffer, originalName) {
  const ds = new MemoryDataSource(dbName);
  const summary = { collections: [], skipped: [] };

  const add = (rawName, rows, coerceText) => {
    if (!rows.length) { summary.skipped.push({ file: rawName, reason: 'no records' }); return; }
    if (rows.length > LIMITS.maxRowsPerCollection) throw new UserError(`${rawName}: more than ${LIMITS.maxRowsPerCollection.toLocaleString()} records (split the file or filter it first)`);
    let name = safeName(rawName), n = 2;
    while (ds.collections.has(name)) name = `${safeName(rawName)}_${n++}`;   // never overwrite another file's data
    ds.addCollection(name, rows, { coerceText });
    summary.collections.push({ name, rows: rows.length });
  };

  const ingest = async (buf, fileName, base) => {
    const ext = path.extname(fileName).toLowerCase();
    const parsed = await PARSERS[ext](buf, fileName);
    for (const p of parsed) add(parsed.length > 1 && p.name ? `${base}_${p.name}` : (p.name || base), p.rows, p.coerceText);
  };

  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.zip') {
    let zip;
    try { zip = new AdmZip(buffer); } catch { throw new UserError('Could not read the ZIP file'); }
    const entries = zip.getEntries().filter((e) => !e.isDirectory);
    if (entries.length > LIMITS.zipMaxEntries) throw new UserError(`ZIP has more than ${LIMITS.zipMaxEntries} files`);
    // Check the declared sizes BEFORE inflating anything (zip-bomb guard)
    const total = entries.reduce((a, e) => a + e.header.size, 0);
    if (total > LIMITS.zipMaxUncompressedBytes) throw new UserError('ZIP expands to more than the allowed size');
    for (const e of entries) {
      const n = e.entryName;
      if (n.includes('..') || n.startsWith('/') || path.basename(n).startsWith('.') || n.startsWith('__MACOSX')) { summary.skipped.push({ file: n, reason: 'ignored' }); continue; }
      const eext = path.extname(n).toLowerCase();
      if (!PARSERS[eext]) { summary.skipped.push({ file: n, reason: 'unsupported type' }); continue; }
      const dir = path.dirname(n);
      const base = path.basename(n, eext);
      await ingest(e.getData(), n, dir && dir !== '.' && ds.collections.has(safeName(base)) ? `${dir}_${base}` : base);
    }
  } else if (PARSERS[ext]) {
    await ingest(buffer, originalName, path.basename(originalName, ext));
  } else {
    throw new UserError(`Unsupported file type "${ext || originalName}". Use ${SUPPORTED.join(', ')} or .zip`);
  }

  if (!summary.collections.length) throw new UserError('No usable records found in the upload');
  return { ds, summary };
}

// ---------- route handlers ----------
export const processUpload = async (req, res, PRODUCTS, dataSources) => {
  const file = req.file;
  try {
    if (!file) return res.status(400).json({ error: 'No file uploaded' });
    const owner = req.user?.email;

    const mine = PRODUCTS.filter((p) => p.isUploaded && p.owner === owner);
    if (mine.length >= LIMITS.maxUploadsPerUser) {
      return res.status(409).json({ error: `You can keep up to ${LIMITS.maxUploadsPerUser} uploaded datasets. Delete one first.` });
    }

    let business = {};
    try {
      const cfg = req.body.config ? JSON.parse(req.body.config) : {};
      business = Object.fromEntries(Object.entries(cfg).filter(([k]) => BUSINESS_KEYS.includes(k)));
    } catch { /* ignore a malformed optional config */ }

    const productId = `uploaded-${crypto.randomBytes(4).toString('hex')}`;
    const dbName = `db-${productId}`;
    const buffer = await fs.promises.readFile(file.path);
    const { ds, summary } = await buildDataSource(dbName, buffer, file.originalname);

    const name = (req.body.productName || path.basename(file.originalname, path.extname(file.originalname)) || 'Uploaded data')
      .replace(/[^\w .-]/g, '').trim().slice(0, 60) || 'Uploaded data';
    const product = {
      id: productId, name, db: dbName, isUploaded: true, owner,
      collections: ['*'], business, dateUploaded: new Date().toISOString(),
    };
    dataSources.set(productId, ds);
    PRODUCTS.push(product);

    res.json({ success: true, product: { id: product.id, name: product.name }, summary });
  } catch (error) {
    if (error instanceof UserError) return res.status(400).json({ error: error.message });
    console.error(error);
    res.status(500).json({ error: 'Failed to process upload' });
  } finally {
    if (file) fs.promises.unlink(file.path).catch(() => {});
  }
};

// Remove an uploaded dataset (also used by the expiry sweep)
export const removeUploaded = (PRODUCTS, dataSources, productId) => {
  const i = PRODUCTS.findIndex((p) => p.id === productId && p.isUploaded);
  if (i !== -1) PRODUCTS.splice(i, 1);
  dataSources.delete(productId);
  return i !== -1;
};

export const sweepExpired = (PRODUCTS, dataSources, ttlHours) => {
  const cutoff = Date.now() - ttlHours * 3600 * 1000;
  for (const p of [...PRODUCTS]) if (p.isUploaded && new Date(p.dateUploaded).getTime() < cutoff) removeUploaded(PRODUCTS, dataSources, p.id);
};
