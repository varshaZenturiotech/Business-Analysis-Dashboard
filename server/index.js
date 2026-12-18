import 'dotenv/config';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createAuth } from './auth.js';
import { renderPdf, fmt } from './report.js';
import { seriesInsights } from './insights.js';
import { createBusiness } from './business.js';
import { businessBlocks, businessMethod, businessCompareBlocks } from './businessReport.js';
import { classifyCollectionDomain } from './domainClassification.js';
import { upload, processUpload, removeUploaded, sweepExpired } from './upload.js';
import { suggestMapping } from './mapping.js';

const TESTING = process.env.NODE_ENV === 'test' || process.argv.some((arg) => arg.includes('node:test') || arg.includes('--test') || /(?:^|\/)[^\/]*\.test\.[mc]?[jt]s$/i.test(arg));
const DEMO = process.argv.includes('--demo') || process.env.DEMO === 'true' || TESTING;
const { MongoClient } = DEMO ? await import('./demo/fakeMongo.js') : await import('mongodb');
const { MONGO_URI, DB_NAME, PORT = 5000, API_KEY = '', ALLOWED_ORIGIN = 'http://localhost:5173' } = process.env;
const config = JSON.parse(fs.readFileSync(new URL(DEMO ? './config/products.demo.json' : './config/products.json', import.meta.url), 'utf8'));
const PRODUCTS = config.products;
const RULES = config.exclusionRules;
const SENSITIVE = (process.env.SENSITIVE_FIELDS || 'email,phone,password,token,secret,session,auth,health,diagnosis,medication,patient,ssn,passport,address,ip,name,notes,transcript,message,content,summary,feedback,chat,medical')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const SAMPLE_SIZE = Number(process.env.SAMPLE_SIZE || 500);
const MAX_PAGE_SIZE = Math.min(200, Math.max(10, Number(process.env.MAX_PAGE_SIZE || 50)));
const MAX_AGGREGATE_LIMIT = Math.max(5000, Number(process.env.MAX_AGGREGATE_LIMIT || 250000));
// Production safety: every query gets a time limit and few run at once, so the dashboard cannot slow the live database.
const QUERY_MS = Number(process.env.QUERY_TIMEOUT_MS || 30000);
const CONCURRENCY = Math.max(1, Number(process.env.PROFILE_CONCURRENCY || 2));
// Collections whose VALUES may never be shown (counts, trends and completeness still work). Exact names or 'regex:<pattern>'.
const PROTECTED = (config.protectedCollections || []).map((s) => (s.startsWith('regex:') ? new RegExp(s.slice(6), 'i') : s));
const isProtected = (name) => PROTECTED.some((p) => (p instanceof RegExp ? p.test(name) : p === name));
// Field names that usually hold free text; their values are never shown, in any collection (new ones included).
const CONTENT_RE = /(message|content|text|body|note|diary|journal|transcript|prompt|response|answer|comment|summary|reflection|feedback|reason|bio|diagnosis|medication|prescription|chat|health|medical|plan|outcome)/i;
const MAX_DISTINCT = 30, MAX_LEN = 40;

// One MongoClient per distinct connection string. A product picks its server with `uriEnv`
// (name of an env variable, default MONGO_URI) and its database with `db` (default DB_NAME).
const clients = new Map();
for (const p of PRODUCTS) {
  const envName = p.uriEnv || 'MONGO_URI';
  if (!TESTING && !DEMO && !process.env[envName]) { console.error(`Product "${p.id}": env variable ${envName} is not set in server/.env`); process.exit(1); }
  if (!(p.db || DB_NAME)) { console.error(`Product "${p.id}": set "db" in products.json or DB_NAME in server/.env`); process.exit(1); }
}
for (const p of PRODUCTS) {
  const envName = p.uriEnv || 'MONGO_URI';
  if (TESTING) continue;
  if (!clients.has(envName)) {
    const c = new MongoClient(process.env[envName]);
    await c.connect();
    clients.set(envName, c);
  }
}
// Uploaded datasets live in memory (productId -> MemoryDataSource)
const uploaded = new Map();
const UPLOAD_TTL_HOURS = +process.env.UPLOAD_TTL_HOURS || 24;
setInterval(() => sweepExpired(PRODUCTS, uploaded, UPLOAD_TTL_HOURS), 15 * 60 * 1000).unref();
const dbFor = (product) => {
  if (product.isUploaded) return uploaded.get(product.id);
  const envName = product.uriEnv || 'MONGO_URI';
  const db = clients.get(envName).db(product.db || DB_NAME);
  db.cacheKey = `${envName}:${db.databaseName}`; // two clusters may reuse the same database name
  return db;
};

// ---------- helpers ----------
const isSensitive = (path) => {
  const last = path.split('.').pop().toLowerCase();
  return SENSITIVE.some((s) => last.includes(s));
};
const typeOf = (v) =>
  v === null || v === undefined ? 'null'
  : Array.isArray(v) ? 'array'
  : v instanceof Date ? 'date'
  : v && v._bsontype ? String(v._bsontype).toLowerCase()
  : typeof v;

function flatten(obj, prefix, out, depth = 0) {
  for (const [k, v] of Object.entries(obj)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (typeOf(v) === 'object' && depth < 2) flatten(v, p, out, depth + 1);
    else out[p] = v;
  }
}

// ---------- product / exclusion logic ----------
async function collectionsOf(product) {
  const list = await dbFor(product).listCollections({}, { nameOnly: true }).toArray();
  const all = list.map((c) => c.name).filter((n) => !n.startsWith('system.'));
  const specs = product.collections?.length ? product.collections : ['*'];
  const hit = new Set();
  for (const spec of specs) {
    if (spec === '*') all.forEach((n) => hit.add(n));
    else if (spec.startsWith('regex:')) {
      const re = new RegExp(spec.slice(6), 'i');
      all.filter((n) => re.test(n)).forEach((n) => hit.add(n));
    } else if (all.includes(spec)) hit.add(spec);
  }
  return [...hit].sort();
}

const USER_HINT_RE = /(user|member|profile|account|customer|client|patient|student|person|owner|participant|subscriber|employee|ssid|uid|owner_id)/i;
const ORG_HINT_RE = /(org|organization|tenant|account|team|group|suborg|sub_org|company|client)/i;
const ANALYTICS_HINT_RE = /(event|session|analytics|activity|engagement|usage|log|campaign|report|conversion|retention|journey|intervention|feedback|checkin|survey|booking|visit|message|conversation|lesson|lesson|insight)/i;

function classifyCollection(name, fields, selected) {
  const fieldNames = fields.map((f) => f.path.split('.').pop().toLowerCase());
  const dateFields = fields.filter((f) => f.type === 'date').map((f) => f.path);
  const userFields = fields.filter((f) => USER_HINT_RE.test(f.path) || USER_HINT_RE.test(f.path.split('.').pop())).map((f) => f.path);
  const orgFields = fields.filter((f) => ORG_HINT_RE.test(f.path) || ORG_HINT_RE.test(f.path.split('.').pop())).map((f) => f.path);
  const businessStyle = ANALYTICS_HINT_RE.test(name) || fieldNames.some((x) => ANALYTICS_HINT_RE.test(x));
  const isSystem = /^(system\.|cache|tmp|temp|precomputed|audit|auditlogs|logs?|session|config|settings|global_|metadata|schema)/i.test(name) || name.includes('cache') || name.includes('config') || name.includes('settings');
  const score = (dateFields.length ? 2 : 0) + (userFields.length ? 3 : 0) + (orgFields.length ? 2 : 0) + (businessStyle ? 2 : 0);

  if (selected) return {
    status: 'included',
    eligibleForAnalysis: true,
    businessScore: score,
    reason: 'Explicitly selected for this product in the product config.',
    dateFields,
    userFields,
    orgFields,
  };

  if (isSystem) return {
    status: 'excluded',
    eligibleForAnalysis: false,
    businessScore: score,
    reason: 'System or metadata collection: low business value and often internal-only.',
    dateFields,
    userFields,
    orgFields,
  };

  if (score >= 5 && dateFields.length > 0) return {
    status: 'awaiting_review',
    eligibleForAnalysis: true,
    businessScore: score,
    reason: 'Likely business collection: it has date fields and user/org-like identifiers but is not yet selected in the product config.',
    dateFields,
    userFields,
    orgFields,
  };

  if (score >= 3 && businessStyle) return {
    status: 'awaiting_review',
    eligibleForAnalysis: true,
    businessScore: score,
    reason: 'Likely analytics collection based on naming and field hints; it may need manual review before analysis.',
    dateFields,
    userFields,
    orgFields,
  };

  return {
    status: 'excluded',
    eligibleForAnalysis: false,
    businessScore: score,
    reason: 'No strong business signal found (no reliable user/date/org keys). It is not currently part of the business analysis scope.',
    dateFields,
    userFields,
    orgFields,
  };
}

export const parseExclude = (q) =>
  String(q || '').split(',').map((s) => s.trim()).filter((id) => RULES.some((r) => r.id === id));

export function ruleConditions(rule, fieldSet) {
  const fields = (rule.fields || []).filter((f) => fieldSet.has(f));
  if (rule.type === 'regex') return fields.map((f) => ({ [f]: { $regex: rule.pattern, $options: rule.flags || 'i' } }));
  if (rule.type === 'in' && rule.values?.length) return fields.map((f) => ({ [f]: { $in: rule.values } }));
  return [];
}

async function fieldSetForDoc(doc) {
  const flat = {};
  flatten(doc, '', flat);
  return new Set(Object.keys(flat));
}

async function collectionUsersToExclude(db, collectionName, ruleSet, identityField) {
  if (!collectionName || !identityField || !ruleSet.length) return [];
  const sample = await db.collection(collectionName).findOne({}, { projection: { _id: 0 } });
  if (!sample) return [];
  const fieldSet = await fieldSetForDoc(sample);
  const conds = ruleSet.flatMap((rule) => ruleConditions(rule, fieldSet));
  if (!conds.length) return [];
  const rows = await db.collection(collectionName).aggregate([
    { $match: { $or: conds } },
    { $group: { _id: `$${identityField}` } },
    { $limit: Math.min(5000, MAX_AGGREGATE_LIMIT) },
  ], { allowDiskUse: true, maxTimeMS: QUERY_MS }).toArray();
  return rows.map((r) => String(r._id)).filter((v) => v !== null && v !== undefined && v !== '');
}

async function collectionOrgIdsToExclude(db, collectionNames, ruleSet, orgField) {
  if (!collectionNames.length || !orgField || !ruleSet.length) return [];
  const candidates = [];
  for (const collectionName of collectionNames) {
    const sample = await db.collection(collectionName).findOne({}, { projection: { _id: 0 } });
    if (!sample) continue;
    const fieldSet = await fieldSetForDoc(sample);
    if (!fieldSet.has(orgField) && ![...fieldSet].some((f) => /org|organization|tenant|account/i.test(f))) continue;
    candidates.push({ name: collectionName, fieldSet });
  }
  const values = new Set();
  for (const candidate of candidates) {
    const conds = ruleSet.flatMap((rule) => ruleConditions(rule, candidate.fieldSet));
    if (!conds.length) continue;
    const orgKey = ['orgId', 'organizationId', 'organization', 'accountId', 'tenantId'].find((f) => candidate.fieldSet.has(f));
    if (!orgKey) continue;
    const rows = await db.collection(candidate.name).aggregate([
      { $match: { $or: conds } },
      { $group: { _id: `$${orgKey}` } },
      { $limit: Math.min(5000, MAX_AGGREGATE_LIMIT) },
    ], { allowDiskUse: true, maxTimeMS: QUERY_MS }).toArray();
    rows.forEach((r) => { if (r._id !== null && r._id !== undefined && r._id !== '') values.add(String(r._id)); });
  }
  return [...values];
}

export async function buildFilter(product, enabledIds, fieldSet, collectionName, db) {
  const and = [];
  if (product.scope && fieldSet.has(product.scope.field)) {
    const { field, value } = product.scope;
    and.push({ [field]: Array.isArray(value) ? { $in: value } : value });
  }
  const directRules = RULES.filter((r) => enabledIds.includes(r.id));
  const directNor = directRules.flatMap((r) => ruleConditions(r, fieldSet));
  if (directNor.length) and.push({ $nor: directNor });

  if (enabledIds.length && db && collectionName) {
    const bcfg = product.business || {};
    if (Array.isArray(bcfg.activityCollections) && bcfg.activityCollections.includes(collectionName) && fieldSet.has(bcfg.activityUserField || 'userId') && bcfg.signupCollection && bcfg.signupUserField) {
      const excludedUsers = await collectionUsersToExclude(db, bcfg.signupCollection, directRules, bcfg.signupUserField);
      if (excludedUsers.length) and.push({ [(bcfg.activityUserField || 'userId')]: { $nin: excludedUsers } });
    }

    const orgField = ['orgId', 'organizationId', 'organization', 'accountId', 'tenantId'].find((f) => fieldSet.has(f));
    if (orgField) {
      const collectionNames = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
      const orgCandidates = ['organizations', 'organization', 'sub_organizations', 'organization_engagement', 'accounts', 'customers', 'tenants']
        .filter((n) => collectionNames.includes(n));
      const excludedOrgs = await collectionOrgIdsToExclude(db, orgCandidates, directRules, orgField);
      if (excludedOrgs.length) and.push({ [orgField]: { $nin: excludedOrgs } });
    }
  }

  return and.length ? { $and: and } : {};
}

// ---------- profiling (cached) ----------
const cache = new Map();
const TTL = 5 * 60 * 1000;

async function profileCollection(db, name, filter = {}) {
  const key = `${db.cacheKey}|${name}|${JSON.stringify(filter)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.data;

  const col = db.collection(name);
  const hasFilter = Object.keys(filter).length > 0;
  const rawCount = hasFilter ? await col.countDocuments({}, { maxTimeMS: QUERY_MS }) : await col.estimatedDocumentCount({ maxTimeMS: QUERY_MS });
  const count = hasFilter ? await col.countDocuments(filter, { maxTimeMS: QUERY_MS }) : rawCount;

  const pipeline = [...(hasFilter ? [{ $match: filter }] : []), { $sample: { size: Math.min(SAMPLE_SIZE, Math.max(count, 1)) } }];
  const sample = count ? await col.aggregate(pipeline, { allowDiskUse: true, maxTimeMS: QUERY_MS }).toArray() : [];

  const stats = new Map();
  for (const doc of sample) {
    const flat = {};
    flatten(doc, '', flat);
    for (const [path, v] of Object.entries(flat)) {
      if (v === null || v === undefined || v === '') continue;
      let s = stats.get(path);
      if (!s) { s = { present: 0, types: {}, distinct: new Set() }; stats.set(path, s); }
      s.present++;
      const t = typeOf(v);
      s.types[t] = (s.types[t] || 0) + 1;
      if (s.distinct.size <= 50 && t !== 'object' && t !== 'array') s.distinct.add(String(v));
      if (typeof v === 'string') s.maxLen = Math.max(s.maxLen || 0, v.length);
    }
  }

  const n = sample.length || 1;
  const fields = [...stats].map(([path, s]) => {
    const type = Object.entries(s.types).sort((a, b) => b[1] - a[1])[0][0];
    // Fail closed: only dates, numbers and booleans, or short low-variety labels (status, type, category), may show values.
    const last = path.split('.').pop();
    const heldBack = !['date', 'number', 'boolean'].includes(type) &&
      (isProtected(name) || CONTENT_RE.test(last) || s.distinct.size > MAX_DISTINCT || (s.maxLen || 0) > MAX_LEN);
    return {
      path, type,
      missingPct: +((1 - s.present / n) * 100).toFixed(1),
      distinctSample: s.distinct.size,
      mixedTypes: Object.keys(s.types).length > 1,
      sensitive: isSensitive(path) || heldBack,
    };
  }).sort((a, b) => a.path.localeCompare(b.path));

  const dateFields = fields.filter((f) => f.type === 'date');
  const dateField = (dateFields.find((f) => /creat|timestamp|date|time/i.test(f.path)) || dateFields[0])?.path || null;

  let minDate = null, maxDate = null;
  if (dateField && count) {
    const r = await col.aggregate([
      { $match: { $and: [filter, { [dateField]: { $type: 'date' } }] } },
      { $group: { _id: null, min: { $min: `$${dateField}` }, max: { $max: `$${dateField}` } } },
    ]).toArray();
    if (r[0]) { minDate = r[0].min; maxDate = r[0].max; }
  }

  const scored = fields.filter((f) => f.path !== '_id');
  const completeness = scored.length
    ? +(scored.reduce((a, f) => a + (100 - f.missingPct), 0) / scored.length).toFixed(1)
    : null;

  const excluded = Math.max(0, rawCount - count);
  const data = {
    name, rawCount, count, excluded,
    excludedPct: rawCount ? +((excluded / rawCount) * 100).toFixed(1) : 0,
    sampled: sample.length, fields, dateField, minDate, maxDate, completeness,
  };
  cache.set(key, { at: Date.now(), data });
  return data;
}

// Raw schema + filtered profile for one collection of one product
async function analyse(product, name, enabled) {
  const db = dbFor(product);
  const schema = await profileCollection(db, name, {});
  const filter = await buildFilter(product, enabled, new Set(schema.fields.map((f) => f.path)), name, db);
  const prof = Object.keys(filter).length ? await profileCollection(db, name, filter) : schema;
  return { db, schema, filter, prof };
}

async function productOverview(product, enabled) {
  const names = await collectionsOf(product);
  const rows = [];
  for (let i = 0; i < names.length; i += CONCURRENCY) {
    const batch = await Promise.all(names.slice(i, i + CONCURRENCY).map(async (n) => (await analyse(product, n, enabled)).prof));
    rows.push(...batch.map(({ fields, ...rest }) => ({ ...rest, fieldCount: fields.length })));
  }
  const totalRaw = rows.reduce((a, c) => a + c.rawCount, 0);
  const total = rows.reduce((a, c) => a + c.count, 0);
  const scored = rows.filter((c) => c.completeness !== null);
  return {
    id: product.id, name: product.name, collections: rows,
    collectionCount: rows.length, totalRaw, totalRecords: total, excluded: totalRaw - total,
    excludedPct: totalRaw ? +(((totalRaw - total) / totalRaw) * 100).toFixed(1) : 0,
    avgCompleteness: scored.length ? +(scored.reduce((a, c) => a + c.completeness, 0) / scored.length).toFixed(1) : null,
    emptyCollections: rows.filter((c) => c.count === 0).length,
  };
}

async function productCollectionInventory(product, enabled) {
  const db = dbFor(product);
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
  const selected = new Set(await collectionsOf(product));
  const rows = [];
  for (let i = 0; i < names.length; i += CONCURRENCY) {
    const batch = await Promise.all(names.slice(i, i + CONCURRENCY).map(async (name) => {
      const schema = await profileCollection(db, name, {});
      const fieldSet = new Set(schema.fields.map((f) => f.path));
      const filter = await buildFilter(product, enabled, fieldSet, name, db);
      const prof = Object.keys(filter).length ? await profileCollection(db, name, filter) : schema;
      const info = classifyCollection(name, prof.fields, selected.has(name));
      const domain = classifyCollectionDomain({ name, fields: prof.fields, productConfig: product.business || {} });
      const summary = {
        name,
        rawCount: prof.rawCount,
        count: prof.count,
        excluded: prof.excluded,
        excludedPct: prof.excludedPct,
        dateFields: info.dateFields,
        userFields: info.userFields,
        orgFields: info.orgFields,
        fieldCount: prof.fields.length,
        fields: prof.fields.slice(0, 12).map((f) => ({ path: f.path, type: f.type, sensitive: f.sensitive })),
        businessScore: info.businessScore,
        status: info.status,
        eligibleForAnalysis: info.eligibleForAnalysis,
        reason: info.reason,
        domain: { id: domain.domainId, label: domain.label, manualReview: domain.manualReview, confidence: domain.confidence },
      };
      return summary;
    }));
    rows.push(...batch);
  }
  const totals = { included: rows.filter((r) => r.status === 'included').length, awaitingReview: rows.filter((r) => r.status === 'awaiting_review').length, excluded: rows.filter((r) => r.status === 'excluded').length };
  const domainMap = new Map();
  for (const row of rows) {
    const key = row.domain?.id || 'manual-review';
    const current = domainMap.get(key) || {
      id: key,
      label: row.domain?.label || 'Manual review needed',
      manualReview: !!row.domain?.manualReview,
      count: 0,
      records: 0,
      rawRecords: 0,
      collections: [],
      statuses: { included: 0, awaitingReview: 0, excluded: 0 },
    };
    current.count += 1;
    current.records += row.count;
    current.rawRecords += row.rawCount;
    current.collections.push(row.name);
    current.statuses[row.status] = (current.statuses[row.status] || 0) + 1;
    domainMap.set(key, current);
  }
  const domainSummary = [...domainMap.values()].sort((a, b) => b.records - a.records || a.label.localeCompare(b.label)).map((entry) => ({
    ...entry,
    collections: entry.collections.sort(),
    included: entry.statuses.included || 0,
    awaitingReview: entry.statuses.awaitingReview || 0,
    excluded: entry.statuses.excluded || 0,
  }));
  return { id: product.id, name: product.name, totalCollections: rows.length, totals, collections: rows.sort((a, b) => (b.businessScore ?? 0) - (a.businessScore ?? 0) || a.name.localeCompare(b.name)), domainSummary };
}

const { productBusiness } = createBusiness({ collectionsOf, analyse, QUERY_MS, CONCURRENCY, isProtected, ruleConditions, RULES, config, DEMO });
const clampPage = (value, fallback = 1) => {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};
const clampLimit = (value, fallback = 25) => {
  const n = Number(value ?? fallback);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(n)));
};
const paginate = (items, page, limit) => {
  const total = Array.isArray(items) ? items.length : 0;
  const size = clampLimit(limit, Math.min(MAX_PAGE_SIZE, 25));
  const current = clampPage(page, 1);
  const start = (current - 1) * size;
  const rows = total ? items.slice(start, start + size) : [];
  return { page: current, pageSize: size, total, totalPages: total ? Math.max(1, Math.ceil(total / size)) : 0, rows };
};

// ---------- app ----------
const app = express();
app.use(helmet());
app.use(cors({ origin: ALLOWED_ORIGIN, credentials: true }));
app.use((req, res, next) => {
  if (!DEMO && API_KEY && req.get('x-api-key') !== API_KEY) return res.status(401).json({ error: 'Unauthorized' });
  next();
});
// Real authentication: /api/auth/* is public, everything else under /api needs a valid session
if (!TESTING) {
  const auth = await createAuth({ demo: DEMO, env: process.env });
  app.use('/api/auth', auth.router);
  app.use('/api', auth.requireAuth);
}
// Uploaded datasets are private to the user who uploaded them
const visibleTo = (req) => PRODUCTS.filter((p) => !p.isUploaded || p.owner === req.user?.email);
const findProduct = (req) => visibleTo(req).find((p) => p.id === req.params.pid);
const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error' });
});

app.get('/api/config', (req, res) => {
  res.json({
    demo: DEMO,
    products: visibleTo(req).map(({ id, name, isUploaded }) => ({ id, name, ...(isUploaded ? { uploaded: true } : {}) })),
    rules: RULES.map(({ id, label, description, default: d }) => ({ id, label, description, default: !!d })),
  });
});

// ---------- uploaded datasets ----------
app.post('/api/upload', upload, wrap((req, res) => processUpload(req, res, PRODUCTS, uploaded)));

app.get('/api/uploads', (req, res) => {
  res.json(visibleTo(req).filter((p) => p.isUploaded).map(({ id, name, dateUploaded }) => ({ id, name, dateUploaded, expiresInHours: UPLOAD_TTL_HOURS })));
});

app.get('/api/products/:pid/mapping', wrap(async (req, res) => {
  const p = findProduct(req);
  if (!p?.isUploaded) return res.status(404).json({ error: 'Not an uploaded dataset' });
  res.json({ ...(await suggestMapping(uploaded.get(p.id))), ...p.business });
}));

app.post('/api/products/:pid/mapping', express.json(), wrap(async (req, res) => {
  const p = findProduct(req);
  if (!p?.isUploaded) return res.status(404).json({ error: 'Not an uploaded dataset' });
  const names = (await uploaded.get(p.id).listCollections().toArray()).map((c) => c.name);
  const b = req.body || {};
  const str = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined);
  const list = (v) => (Array.isArray(v) ? v.map(str).filter((n) => n && names.includes(n)) : undefined);
  const next = {
    signupCollection: names.includes(b.signupCollection) ? b.signupCollection : undefined,
    signupUserField: str(b.signupUserField),
    activityUserField: str(b.activityUserField),
    activityCollections: list(b.activityCollections),
  };
  p.business = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined));
  res.json({ success: true, business: p.business });
}));

app.delete('/api/products/:pid', wrap(async (req, res) => {
  const p = findProduct(req);
  if (!p?.isUploaded) return res.status(404).json({ error: 'Not an uploaded dataset' });
  removeUploaded(PRODUCTS, uploaded, p.id);
  res.json({ success: true });
}));

app.get('/api/products/:pid/overview', wrap(async (req, res) => {
  const product = findProduct(req);
  if (!product) return res.status(404).json({ error: 'Unknown product' });
  res.json(await productOverview(product, parseExclude(req.query.exclude)));
}));

app.get('/api/products/:pid/collections/inventory', wrap(async (req, res) => {
  const product = findProduct(req);
  if (!product) return res.status(404).json({ error: 'Unknown product' });
  const inventory = await productCollectionInventory(product, parseExclude(req.query.exclude));
  const page = clampPage(req.query.page, 1);
  const limit = clampLimit(req.query.limit, Math.min(MAX_PAGE_SIZE, 25));
  const sliced = paginate(inventory.collections, page, limit);
  res.json({ ...inventory, page: sliced.page, pageSize: sliced.pageSize, totalPages: sliced.totalPages, totalCollections: inventory.collections.length, collections: sliced.rows });
}));

app.get('/api/products/:pid/collections/domains', wrap(async (req, res) => {
  const product = findProduct(req);
  if (!product) return res.status(404).json({ error: 'Unknown product' });
  const inventory = await productCollectionInventory(product, parseExclude(req.query.exclude));
  const page = clampPage(req.query.page, 1);
  const limit = clampLimit(req.query.limit, Math.min(MAX_PAGE_SIZE, 10));
  const sliced = paginate(inventory.domainSummary, page, limit);
  res.json({ id: product.id, name: product.name, totalDomains: inventory.domainSummary.length, page: sliced.page, pageSize: sliced.pageSize, totalPages: sliced.totalPages, domainSummary: sliced.rows });
}));

app.get('/api/compare', wrap(async (req, res) => {
  const enabled = parseExclude(req.query.exclude);
  const out = [];
  for (const p of visibleTo(req)) {
    const { collections, ...summary } = await productOverview(p, enabled);
    out.push(summary);
  }
  res.json(out);
}));

async function resolve(req, res) {
  const product = findProduct(req);
  if (!product) { res.status(404).json({ error: 'Unknown product' }); return null; }
  const names = await collectionsOf(product);
  if (!names.includes(req.params.name)) { res.status(404).json({ error: 'Unknown collection' }); return null; }
  return { product, enabled: parseExclude(req.query.exclude), ...(await analyse(product, req.params.name, parseExclude(req.query.exclude))) };
}
const validField = (schema, field, { type } = {}) => {
  const f = schema.fields.find((x) => x.path === field);
  return !!f && !f.sensitive && !field.startsWith('$') && (!type || f.type === type);
};
const BASE = '/api/products/:pid/collections/:name';

app.get(`${BASE}/profile`, wrap(async (req, res) => {
  const ctx = await resolve(req, res); if (!ctx) return;
  const fieldSet = new Set(ctx.schema.fields.map((f) => f.path));
  // how many records each rule would remove on its own (rules can overlap)
  const exclusions = [];
  const unsupported = [];
  for (const rule of RULES) {
    const conds = ruleConditions(rule, fieldSet);
    const matched = conds.length ? await ctx.db.collection(req.params.name).countDocuments({ $or: conds }, { maxTimeMS: QUERY_MS }) : 0;
    const applies = conds.length > 0;
    const enabled = ctx.enabled.includes(rule.id);
    exclusions.push({ id: rule.id, label: rule.label, matched, applies, enabled, support: applies ? 'direct field match' : 'no matching field in this collection', reason: applies ? 'This collection has the fields required for this filter.' : 'This collection cannot support this filter because the relevant field is absent.' });
    if (enabled && !applies) unsupported.push({ id: rule.id, label: rule.label, reason: 'No matching field in this collection; a verified relationship is required before this filter can be applied.' });
  }
  res.json({ ...ctx.prof, fields: ctx.schema.fields.map((f) => ({ ...f, missingPct: ctx.prof.fields.find((x) => x.path === f.path)?.missingPct ?? 100 })), exclusions, unsupportedRules: unsupported });
}));

app.get(`${BASE}/timeseries`, wrap(async (req, res) => {
  const ctx = await resolve(req, res); if (!ctx) return;
  const { dateField, interval = 'month', metric = 'count', valueField } = req.query;
  if (!validField(ctx.schema, dateField, { type: 'date' })) return res.status(400).json({ error: 'Invalid dateField' });
  if (!['day', 'week', 'month'].includes(interval)) return res.status(400).json({ error: 'Invalid interval' });
  if (!['count', 'sum', 'avg'].includes(metric)) return res.status(400).json({ error: 'Invalid metric' });
  if (metric !== 'count' && !validField(ctx.schema, valueField, { type: 'number' })) return res.status(400).json({ error: 'Invalid valueField' });

  const value = metric === 'count' ? { $sum: 1 } : { [`$${metric}`]: `$${valueField}` };
  const rows = await ctx.db.collection(req.params.name).aggregate([
    { $match: { $and: [ctx.filter, { [dateField]: { $type: 'date' } }] } },
    { $group: { _id: { $dateTrunc: { date: `$${dateField}`, unit: interval } }, value } },
    { $sort: { _id: 1 } },
  ], { allowDiskUse: true, maxTimeMS: QUERY_MS }).toArray();
  res.json(rows.map((r) => ({ period: r._id, value: +Number(r.value).toFixed(2) })));
}));

app.get(`${BASE}/distribution`, wrap(async (req, res) => {
  const ctx = await resolve(req, res); if (!ctx) return;
  const { field } = req.query;
  const limit = Math.min(Number(req.query.limit) || 10, 25);
  if (!validField(ctx.schema, field)) return res.status(400).json({ error: 'Invalid or masked field' });
  const rows = await ctx.db.collection(req.params.name).aggregate([
    { $match: { $and: [ctx.filter, { [field]: { $nin: [null, ''] } }] } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: limit },
  ], { allowDiskUse: true, maxTimeMS: QUERY_MS }).toArray();
  const total = rows.reduce((a, r) => a + r.count, 0) || 1;
  res.json(rows.map((r) => ({ label: String(r._id), count: r.count, pct: +((r.count / total) * 100).toFixed(1) })));
}));


app.get('/api/products/:pid/business', wrap(async (req, res) => {
  const product = findProduct(req);
  if (!product) return res.status(404).json({ error: 'Unknown product' });
  res.json(await productBusiness(product, parseExclude(req.query.exclude)));
}));

// One row per product: headline numbers and top insights, for the comparison page
app.get('/api/business', wrap(async (req, res) => {
  const enabled = parseExclude(req.query.exclude);
  const out = [];
  for (const p of visibleTo(req)) {
    const b = await productBusiness(p, enabled);
    out.push({ id: p.id, name: p.name, available: b.available, reason: b.reason, kpis: b.kpis, topInsights: b.insights.slice(0, 3), retention: b.retention?.newUserRetention ?? null, lifecycle: b.engagement?.lifecycle ?? null });
  }
  res.json(out);
}));

// ---------- PDF report ----------
const pct = (a, b) => (b ? +((a / b) * 100).toFixed(1) : 0);
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '-');
const today = () => new Date().toISOString().slice(0, 10);

async function monthlySeries(db, name, filter, dateField) {
  const rows = await db.collection(name).aggregate([
    { $match: { $and: [filter, { [dateField]: { $type: 'date' } }] } },
    { $group: { _id: { $dateTrunc: { date: `$${dateField}`, unit: 'month' } }, value: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ], { allowDiskUse: true, maxTimeMS: QUERY_MS }).toArray();
  return rows.map((r) => ({ label: new Date(r._id).toISOString().slice(0, 7), value: r.value }));
}

const scopeText = (label, totalRecords, totalRaw, excluded, excludedPct, enabled) => {
  const names = RULES.filter((r) => enabled.includes(r.id)).map((r) => r.label);
  return names.length
    ? `Scope: ${label}. ${fmt(totalRecords)} of ${fmt(totalRaw)} records analysed after excluding ${fmt(excluded)} (${excludedPct}%): ${names.join(', ')}.`
    : `Scope: ${label}. No exclusions applied, so figures include any internal and test data (${fmt(totalRaw)} records).`;
};

const rulesAppendix = (enabled) => [
  { type: 'h1', text: 'Appendix C: exclusion rules and method' },
  { type: 'table', cols: [{ label: 'Rule', w: 150 }, { label: 'Status', w: 70 }, { label: 'What it removes', w: 275 }],
    rows: RULES.map((r) => [r.label, enabled.includes(r.id) ? 'Excluded' : 'Not applied', r.description || '']) },
  { type: 'bullets', items: [
    'Record counts and trends are exact. Completeness is estimated from a random sample of up to ' + SAMPLE_SIZE + ' records per collection.',
    'Trends count records per month using each collection\'s main date field. The latest month may be incomplete.',
    'A record is excluded when it matches any enabled rule on any of that rule\'s fields. Collections without a rule\'s field are not filtered by it.',
    'This report contains aggregated figures only. No individual records are included, and sensitive fields are masked.',
  ] },
];

async function productReport(product, enabled, topN) {
  const ov = await productOverview(product, enabled);
  const rows = [...ov.collections].sort((a, b) => b.count - a.count);
  const biz = await productBusiness(product, enabled);
  const inventory = await productCollectionInventory(product, enabled);
  const coverageSummary = [
    { label: 'Discovered collections', value: fmt(inventory.totalCollections) },
    { label: 'Mapped collections', value: fmt(inventory.totals.included) },
    { label: 'Excluded collections', value: fmt(inventory.totals.excluded) },
    { label: 'Require review', value: fmt(inventory.totals.awaitingReview) },
  ];
  const blocks = [{ type: 'note', text: scopeText(product.name, ov.totalRecords, ov.totalRaw, ov.excluded, ov.excludedPct, enabled) }, ...businessBlocks(biz), { type: 'pagebreak' },
    { type: 'h1', text: 'Appendix A: coverage summary' },
    { type: 'kpis', items: coverageSummary.map((item) => ({ label: item.label, value: item.value })) },
    { type: 'p', text: 'Product coverage summary: discovered collections are those present in the target database, mapped collections are explicitly in scope and suitable for business analysis, excluded collections are filtered out by product scope or exclusion rules, and review collections need a manual decision before they are trusted for business metrics.' },
    { type: 'pagebreak' },
    { type: 'h1', text: 'Appendix B: data overview and technical diagnostics' }, { type: 'p', text: 'Technical detail behind the figures above: how much data exists, how much was excluded, how complete it is, and which collections need closer review.' }];

  // A1. Data health summary
  const findings = [];
  if (rows.length && ov.totalRecords) {
    const top3 = rows.slice(0, 3);
    findings.push(`The ${top3.length} largest collections (${top3.map((c) => c.name).join(', ')}) hold ${pct(top3.reduce((a, c) => a + c.count, 0), ov.totalRecords)}% of analysed records.`);
  }
  if (ov.excluded > 0) findings.push(`${fmt(ov.excluded)} records (${ov.excludedPct}%) were internal or test data and are excluded. Raw totals would overstate real usage by that amount.`);
  const noisy = rows.filter((c) => c.excludedPct >= 20).sort((a, b) => b.excludedPct - a.excludedPct);
  if (noisy.length) findings.push(`Collections where 20%+ of records are internal/test: ${noisy.slice(0, 6).map((c) => `${c.name} (${c.excludedPct}%)`).join(', ')}.`);
  const weak = rows.filter((c) => c.completeness !== null && c.completeness < 80 && c.count > 0).sort((a, b) => a.completeness - b.completeness);
  if (weak.length) findings.push(`Collections with completeness under 80%: ${weak.slice(0, 6).map((c) => `${c.name} (${c.completeness}%)`).join(', ')}.`);
  if (ov.emptyCollections) findings.push(`${ov.emptyCollections} collection(s) have no records after exclusions.`);
  const mins = rows.map((c) => c.minDate).filter(Boolean), maxs = rows.map((c) => c.maxDate).filter(Boolean);
  if (mins.length) findings.push(`Data covers ${day(new Date(Math.min(...mins.map((d) => +new Date(d)))))} to ${day(new Date(Math.max(...maxs.map((d) => +new Date(d)))))}.`);

  blocks.push(
    { type: 'h2', text: 'A1. Data health summary' },
    { type: 'kpis', items: [
      { label: 'Collections', value: fmt(ov.collectionCount) },
      { label: 'Records analysed', value: fmt(ov.totalRecords) },
      { label: 'Internal/test excluded', value: `${ov.excludedPct}%` },
      { label: 'Avg completeness', value: ov.avgCompleteness === null ? '-' : `${ov.avgCompleteness}%` },
      { label: 'Empty collections', value: fmt(ov.emptyCollections) },
    ] },
    { type: 'bullets', items: findings.length ? findings : ['No findings: no data matched this product.'] },
  );

  // 2. Volume
  blocks.push(
    { type: 'h2', text: 'A2. Volume by collection' },
    { type: 'bars', title: 'Top collections: real vs excluded records', aName: 'Real data', bName: 'Excluded',
      rows: rows.slice(0, 12).map((c) => ({ label: c.name, a: c.count, b: c.excluded })) },
  );

  // 3. Table
  blocks.push(
    { type: 'h2', text: 'A3. All collections' },
    { type: 'table',
      cols: [{ label: 'Collection', w: 135 }, { label: 'Analysed', w: 65 }, { label: 'Total', w: 65 }, { label: 'Excl. %', w: 50, badIf: (v) => parseFloat(v) >= 20 },
             { label: 'Complete', w: 55, badIf: (v) => v !== '-' && parseFloat(v) < 80 }, { label: 'Period', w: 125 }],
      rows: rows.map((c) => [c.name, fmt(c.count), fmt(c.rawCount), `${c.excludedPct}%`, c.completeness === null ? '-' : `${c.completeness}%`,
        c.minDate ? `${day(c.minDate)} to ${day(c.maxDate)}` : '-']) },
  );

  // 4. Trends for the largest collections that have a date field
  const trendCols = rows.filter((c) => c.dateField && c.count > 0).slice(0, topN);
  const recs = [];
  if (trendCols.length) blocks.push({ type: 'h2', text: `A4. Trends: ${trendCols.length} largest collections` });
  for (const c of trendCols) {
    const ctx = await analyse(product, c.name, enabled);
    const series = await monthlySeries(ctx.db, c.name, ctx.filter, c.dateField);
    blocks.push({ type: 'p', text: `${c.name} (${fmt(c.count)} records)` });
    if (series.length >= 2) blocks.push({ type: 'line', title: `Records per month (by ${c.dateField})`, points: series, caption: 'The latest month may be incomplete.' });
    const items = seriesInsights(series);
    const gaps = ctx.prof.fields.filter((f) => f.path !== '_id' && f.missingPct >= 20);
    const mixed = ctx.prof.fields.filter((f) => f.mixedTypes);
    if (gaps.length) { items.push(`Fields missing in 20%+ of records: ${gaps.slice(0, 5).map((f) => `${f.path} (${f.missingPct}%)`).join(', ')}.`); recs.push(`${c.name}: add validation or defaults for ${gaps.slice(0, 3).map((f) => f.path).join(', ')}.`); }
    if (mixed.length) { items.push(`Mixed data types in: ${mixed.slice(0, 5).map((f) => f.path).join(', ')}.`); recs.push(`${c.name}: normalise types for ${mixed.slice(0, 3).map((f) => f.path).join(', ')} so aggregations stay reliable.`); }
    blocks.push({ type: 'bullets', items: items.length ? items : ['Not enough history for trend findings.'] });
  }

  // 5. Quality and recommendations
  const actions = [];
  if (noisy.length) actions.push('Tag internal and test records at write time (for example an isTest flag) so they can be filtered without pattern matching.');
  if (weak.length) actions.push(`Improve completeness in: ${weak.slice(0, 4).map((c) => c.name).join(', ')}.`);
  if (ov.emptyCollections) actions.push('Review empty collections: confirm whether they are deprecated, unused, or not receiving data.');
  actions.push(...recs.slice(0, 6));
  blocks.push({ type: 'h2', text: 'A5. Data quality actions' }, { type: 'bullets', items: actions.length ? actions : ['No data quality actions identified under the current rules.'] });

  blocks.push(...businessMethod(biz), ...rulesAppendix(enabled));
  return { meta: { title: `${product.name}: Business Analysis Report`, subtitle: `Generated ${today()}  |  ${DEMO ? 'DEMO (dummy) data' : 'Live data from MongoDB'}`, footer: product.name }, blocks };
}

async function compareReport(enabled, products) {
  const ovs = [];
  for (const p of products) { const { collections, ...s } = await productOverview(p, enabled); ovs.push(s); }
  const raw = ovs.reduce((a, o) => a + o.totalRaw, 0), inc = ovs.reduce((a, o) => a + o.totalRecords, 0);
  const findings = [];
  const bySize = [...ovs].sort((a, b) => b.totalRecords - a.totalRecords);
  if (inc) findings.push(`${bySize[0].name} has the most real records (${fmt(bySize[0].totalRecords)}, ${pct(bySize[0].totalRecords, inc)}% of the total).`);
  const noisiest = [...ovs].filter((o) => o.totalRaw).sort((a, b) => b.excludedPct - a.excludedPct)[0];
  if (noisiest && noisiest.excluded) findings.push(`${noisiest.name} has the highest internal/test share: ${noisiest.excludedPct}% (${fmt(noisiest.excluded)} records).`);
  const scored = ovs.filter((o) => o.avgCompleteness !== null).sort((a, b) => a.avgCompleteness - b.avgCompleteness);
  if (scored.length) findings.push(`Lowest data completeness: ${scored[0].name} (${scored[0].avgCompleteness}%).`);
  const bizList = [];
  for (const p of products) { const bz = await productBusiness(p, enabled); bizList.push({ id: p.id, name: p.name, available: bz.available, reason: bz.reason, kpis: bz.kpis, topInsights: bz.insights.slice(0, 3), retention: bz.retention?.newUserRetention ?? null, lifecycle: bz.engagement?.lifecycle ?? null }); }
  const blocks = [
    { type: 'note', text: scopeText('all products', inc, raw, raw - inc, pct(raw - inc, raw), enabled) },
    ...businessCompareBlocks(bizList),
    { type: 'pagebreak' },
    { type: 'h1', text: '2. Data comparison' },
    { type: 'kpis', items: [
      { label: 'Products', value: fmt(ovs.length) }, { label: 'Records analysed', value: fmt(inc) },
      { label: 'Internal/test excluded', value: `${pct(raw - inc, raw)}%` }, { label: 'Collections', value: fmt(ovs.reduce((a, o) => a + o.collectionCount, 0)) },
    ] },
    { type: 'bullets', items: findings.length ? findings : ['No data matched any product.'] },
    { type: 'bars', title: 'Records per product: real vs excluded', aName: 'Real data', bName: 'Excluded', rows: ovs.map((o) => ({ label: o.name, a: o.totalRecords, b: o.excluded })) },
    { type: 'table',
      cols: [{ label: 'Product', w: 140 }, { label: 'Collections', w: 60 }, { label: 'Analysed', w: 70 }, { label: 'Total', w: 70 }, { label: 'Excl. %', w: 50, badIf: (v) => parseFloat(v) >= 20 }, { label: 'Complete', w: 55 }, { label: 'Empty', w: 50 }],
      rows: ovs.map((o) => [o.name, fmt(o.collectionCount), fmt(o.totalRecords), fmt(o.totalRaw), `${o.excludedPct}%`, o.avgCompleteness === null ? '-' : `${o.avgCompleteness}%`, fmt(o.emptyCollections)]) },
    ...rulesAppendix(enabled),
  ];
  return { meta: { title: 'All Products: Business Analysis Comparison', subtitle: `Generated ${today()}  |  ${DEMO ? 'DEMO (dummy) data' : 'Live data from MongoDB'}`, footer: 'All products' }, blocks };
}

function sendPdf(res, filename, { meta, blocks }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  renderPdf(meta, blocks, res);
}

app.get('/api/products/:pid/report.pdf', wrap(async (req, res) => {
  const product = findProduct(req);
  if (!product) return res.status(404).json({ error: 'Unknown product' });
  const topN = Math.min(Math.max(Number(req.query.top) || 5, 0), 10);
  sendPdf(res, `${product.id}-business-analysis-${today()}.pdf`, await productReport(product, parseExclude(req.query.exclude), topN));
}));

app.get('/api/report.pdf', wrap(async (req, res) => {
  sendPdf(res, `all-products-comparison-${today()}.pdf`, await compareReport(parseExclude(req.query.exclude), visibleTo(req)));
}));

const isDirectRun = process.argv[1]
  && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isDirectRun && !TESTING) {
  app.listen(PORT, () => console.log(`API on http://localhost:${PORT} (${PRODUCTS.length} products, ${clients.size} connection(s))${DEMO ? ' [DEMO MODE: dummy data]' : ''}`));
}