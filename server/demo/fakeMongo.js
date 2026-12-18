// Tiny in-memory stand-in for the MongoDB driver, supporting only what the dashboard uses.
import { buildDemoData } from './data.js';

const DATA = buildDemoData();
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const nul = (v) => (v === undefined ? null : v);
const eq = (a, b) => (a instanceof Date && b instanceof Date ? +a === +b : nul(a) === nul(b));
const typeName = (v) => (v === undefined || v === null ? 'null' : v instanceof Date ? 'date' : Array.isArray(v) ? 'array' : typeof v);
const reCache = new Map();

function opMatch(v, cond) {
  if (cond === null || typeof cond !== 'object' || cond instanceof Date || Array.isArray(cond)) return eq(v, cond);
  const keys = Object.keys(cond);
  if (!keys.some((k) => k.startsWith('$'))) return eq(v, cond);
  return keys.every((k) => {
    switch (k) {
      case '$regex': {
        const key = `${cond.$regex}/${cond.$options || ''}`;
        let re = reCache.get(key);
        if (!re) { re = new RegExp(cond.$regex, cond.$options || ''); reCache.set(key, re); }
        return typeof v === 'string' && re.test(v);
      }
      case '$options': return true;
      case '$in': return cond.$in.some((x) => eq(v, x));
      case '$nin': return !cond.$nin.some((x) => eq(v, x));
      case '$ne': return !eq(v, cond.$ne);
      case '$type': return typeName(v) === cond.$type;
      case '$exists': return (v !== undefined) === cond.$exists;
      case '$gt': return v > cond.$gt;
      case '$gte': return v >= cond.$gte;
      case '$lt': return v < cond.$lt;
      case '$lte': return v <= cond.$lte;
      default: throw new Error(`demo engine: unsupported operator ${k}`);
    }
  });
}
function matches(doc, q) {
  return Object.entries(q).every(([k, val]) => {
    if (k === '$and') return val.every((s) => matches(doc, s));
    if (k === '$or') return val.some((s) => matches(doc, s));
    if (k === '$nor') return !val.some((s) => matches(doc, s));
    return opMatch(getPath(doc, k), val);
  });
}

function trunc(d, unit) {
  if (!(d instanceof Date)) return null;
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  if (unit === 'month') return new Date(Date.UTC(y, m, 1));
  if (unit === 'week') return new Date(Date.UTC(y, m, day - d.getUTCDay()));
  return new Date(Date.UTC(y, m, day));
}
function shifted(d, tz) { return d instanceof Date ? new Date(+d + (tz === 'Asia/Kolkata' ? 330 : 0) * 60000) : null; }
function evalExpr(e, doc) {
  if (typeof e === 'number') return e;
  if (typeof e === 'string' && e.startsWith('$')) return getPath(doc, e.slice(1));
  if (e && typeof e === 'object' && !(e instanceof Date) && !Array.isArray(e)) {
    if (e.$dateTrunc) return trunc(evalExpr(e.$dateTrunc.date, doc), e.$dateTrunc.unit);
    if (e.$hour) { const t = shifted(evalExpr(e.$hour.date, doc), e.$hour.timezone); return t ? t.getUTCHours() : null; }
    if (e.$dayOfWeek) { const t = shifted(evalExpr(e.$dayOfWeek.date, doc), e.$dayOfWeek.timezone); return t ? t.getUTCDay() + 1 : null; }
    // plain object (composite _id such as { m: ..., u: ... }): evaluate each part
    return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, evalExpr(v, doc)]));
  }
  return e;
}
function group(docs, spec) {
  const { _id: idSpec, ...accs } = spec;
  const map = new Map();
  for (const d of docs) {
    const id = idSpec === null ? null : nul(evalExpr(idSpec, d));
    const key = id instanceof Date ? `d${+id}` : JSON.stringify(id);
    let g = map.get(key);
    if (!g) { g = { _id: id, st: {} }; map.set(key, g); }
    for (const [name, acc] of Object.entries(accs)) {
      const [op, expr] = Object.entries(acc)[0];
      const v = evalExpr(expr, d);
      const s = (g.st[name] ??= { sum: 0, cnt: 0, min: undefined, max: undefined });
      if (op === '$sum') s.sum += typeof v === 'number' ? v : 0;
      else if (op === '$avg') { if (typeof v === 'number') { s.sum += v; s.cnt++; } }
      else if (op === '$min') { if (v != null && (s.min === undefined || v < s.min)) s.min = v; }
      else if (op === '$max') { if (v != null && (s.max === undefined || v > s.max)) s.max = v; }
      else throw new Error(`demo engine: unsupported accumulator ${op}`);
    }
  }
  return [...map.values()].map((g) => {
    const out = { _id: g._id };
    for (const [name, acc] of Object.entries(accs)) {
      const op = Object.keys(acc)[0], s = g.st[name] || { sum: 0, cnt: 0 };
      out[name] = op === '$sum' ? s.sum : op === '$avg' ? (s.cnt ? s.sum / s.cnt : null) : op === '$min' ? s.min ?? null : s.max ?? null;
    }
    return out;
  });
}
function sample(rows, n) {
  const a = rows.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
function sortRows(rows, spec) {
  const [[f, dir]] = Object.entries(spec);
  return rows.slice().sort((a, b) => { const x = getPath(a, f), y = getPath(b, f); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
}

class DemoCollection {
  constructor(docs) { this.docs = docs; }
  async estimatedDocumentCount() { return this.docs.length; }
  async countDocuments(f = {}) { return this.docs.filter((d) => matches(d, f)).length; }
  aggregate(pipeline) {
    return {
      toArray: async () => {
        let rows = this.docs;
        for (const stage of pipeline) {
          const [op, arg] = Object.entries(stage)[0];
          if (op === '$match') rows = rows.filter((d) => matches(d, arg));
          else if (op === '$sample') rows = sample(rows, arg.size);
          else if (op === '$group') rows = group(rows, arg);
          else if (op === '$sort') rows = sortRows(rows, arg);
          else if (op === '$limit') rows = rows.slice(0, arg);
          else throw new Error(`demo engine: unsupported stage ${op}`);
        }
        return rows;
      },
    };
  }
}
class DemoDb {
  constructor(name) { this.databaseName = name; this.cols = DATA[name] || {}; }
  listCollections() { return { toArray: async () => Object.keys(this.cols).map((name) => ({ name })) }; }
  collection(name) { return new DemoCollection(this.cols[name] || []); }
}
export class MongoClient {
  async connect() {}
  db(name) { return new DemoDb(name); }
}
