import mingo from 'mingo';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;

// Turn a text value (CSV cell, spreadsheet text) into the type it most likely represents.
// `coerceText` is only set for text sources (CSV/XLSX); JSON keeps its own types.
export function coerceValue(v, coerceText = false) {
  if (typeof v !== 'string') return v;
  const s = v.trim();
  if (coerceText) {
    if (s === '') return null;
    if (NUMBER.test(s) && s.length < 16) return Number(s);
    if (/^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
  }
  if (ISO_DATE.test(s) && s.length >= 10) {
    const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s);
    if (!isNaN(d)) return d;
  }
  return coerceText ? s : v;
}

function coerceDoc(doc, coerceText, depth = 0) {
  const out = {};
  for (const [k, v] of Object.entries(doc)) {
    if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) && depth < 3) out[k] = coerceDoc(v, coerceText, depth + 1);
    else out[k] = coerceValue(v, coerceText);
  }
  return out;
}

const matches = (data, query) => (query && Object.keys(query).length ? new mingo.Aggregator([{ $match: query }]).run(data) : data);

// A small in-memory stand-in for a MongoDB database handle, so uploaded files can flow through
// the same analytics code as a live connection (collection(), listCollections().toArray(), aggregate()).
export class MemoryDataSource {
  constructor(dbName) {
    this.dbName = dbName;
    this.databaseName = dbName;
    this.collections = new Map(); // name -> array of documents
    this.cacheKey = `memory:${dbName}`;
  }

  addCollection(name, data, { coerceText = false } = {}) {
    const docs = data.map((doc) => coerceDoc(doc, coerceText));
    this.collections.set(name, docs);
    return docs.length;
  }

  // Mongo-compatible: returns a cursor-like object with toArray()
  listCollections() {
    return { toArray: async () => [...this.collections.keys()].map((name) => ({ name })) };
  }

  collection(name) {
    const data = this.collections.get(name) || [];
    return {
      countDocuments: async (query = {}) => matches(data, query).length,
      estimatedDocumentCount: async () => data.length,
      aggregate: (pipeline) => ({ toArray: async () => new mingo.Aggregator(pipeline).run(data) }),
      findOne: async (query = {}) => matches(data, query)[0] ?? null,
    };
  }
}
