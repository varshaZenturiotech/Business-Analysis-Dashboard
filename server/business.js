// Business insights layer. Turns raw collections into the questions a manager actually asks:
// Are we growing? Do people come back? Who is slipping away? Where is money or effort being wasted?
// Everything is computed from live data as aggregates only (no individual records, no user ids leave the server).
//
// The dashboard is schema-agnostic, so fields are auto-detected. Any product can override detection in
// products.json with a "business" block (see README): userField, activityCollections, signupCollection,
// segmentFields, timezone.

const fmtN = (n) => (n === null || n === undefined ? '-' : Number(n).toLocaleString('en-IN'));
const pct = (a, b) => (b ? +((a / b) * 100).toFixed(1) : null);
const monthKey = (d) => new Date(d).toISOString().slice(0, 7);
const addMonths = (key, n) => { const [y, m] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const monthsBetween = (a, b) => { const [ya, ma] = a.split('-').map(Number), [yb, mb] = b.split('-').map(Number); return (yb - ya) * 12 + (mb - ma); };
const monthName = (key) => new Date(`${key}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const change = (cur, prev) => (prev ? +(((cur - prev) / prev) * 100).toFixed(1) : null);
const signed = (v) => `${v >= 0 ? '+' : ''}${v}%`;

const USER_FIELDS = ['userId', 'user_id', 'uid', 'user.id', 'user._id', 'customerId', 'memberId', 'clientId', 'userEmail', 'user_email', 'email', 'user.email'];
const SIGNUP_NAME = /^(.*[_-])?(users?|members?|customers?|profiles?)$/i;
const NOT_SIGNUP = /(active|analytics|event|session|log|activity|engagement|history|audit|preference|setting|booking|therapist|org|organi[sz]ation|campaign|account)/i;
const SEGMENT_FIELDS = ['plan', 'tier', 'subscription', 'orgId', 'organizationId', 'language', 'device.os', 'platform', 'channel', 'source', 'level', 'role', 'country'];
const PAID_FREE = /^(free|trial|none|basic|guest|starter)$/i;
const OUTCOME_RE = /^(status|outcome|result|state|completed|complete|success|resolved|converted|paid|helpful|finished|verified|sessionType|sentiment|mood|topic|category|isGuest|guest|isAnonymous)$/i;
const RATE_RE = /^(completed|complete|success|resolved|converted|paid|helpful|finished|verified)$/i;
const GUEST_RE = /guest|anonymous/i;
const GUEST_VALUE_RE = /(?:^|[-_\s])(guest|anonymous|visitor|temp|temporary)(?:$|[-_\s])/i;
const NEGATIVE_LABEL = /miss|no.?show|cancel|fail|abandon|not.?helpful|unhelpful|reject|error|refund|drop/i;
const RATING_RE = /^(rating|score|nps|csat|stars)$/i;
const SPEND_RE = /^(spend|cost|budget|adspend|amountSpent)$/i;
const CONV_RE = /^(conversions?|signups?|installs?|leads?|registrations?|purchases?)$/i;
const CLICK_RE = /^(clicks?|visits?)$/i;
const CHANNEL_RE = /^(channel|source|medium|platform)$/i;
const SEAT_RE = /^(seats?|licen[cs]es?|capacity|seatCount|totalSeats)$/i;
const SEATUSE_RE = /^(activeUsers?|active_users|usedSeats|used|enrolled)$/i;
const ROW_CAP = 400000;
const MIN_DATE = new Date('2015-01-01T00:00:00Z');
const validDate = () => ({ $type: 'date', $gte: MIN_DATE, $lte: new Date(Date.now() + 86400000) }); // drops epoch (1970) and far-future placeholder dates
const shapeOf = (u) => (u.includes('@') ? 'email' : /^[0-9a-f]{24}$/i.test(u) ? 'objectId' : /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(u) ? 'uuid' : /^(guest|anon|anonymous|visitor|temp|tmp|session)/i.test(u) ? 'guest/anonymous' : 'other');

const NEG_ACTION = [
  [/miss|no.?show/i, 'Send reminders 24 hours and 1 hour before, and make rescheduling a one-tap action.'],
  [/cancel/i, 'Ask for a reason at cancellation and offer an instant reschedule.'],
  [/not.?helpful|unhelpful/i, 'Review the lowest-rated conversations by topic to find content or model gaps, then fix the top three.'],
  [/fail|error/i, 'Prioritise fixing the failing step and track this failure rate weekly.'],
  [/abandon|drop/i, 'Find the step where people leave and shorten or simplify it.'],
  [/reject|refund/i, 'Review the top reasons and fix the largest one first.'],
];
const negAction = (label) => NEG_ACTION.find(([re]) => re.test(label))?.[1] || 'Find the main cause and set a target to bring this down.';

const metricCatalogTemplate = [
  { id: 'total-registered-users', label: 'Total registered users', denominator: 'Registered user identities', window: 'All time', identitySource: 'Signup collection + authoritative registration field', relevantCollections: ['signupCollection'], availability: 'Requires a real registration collection and a unique user identifier.' },
  { id: 'new-registrations-and-growth-rate', label: 'New registrations and growth rate', denominator: 'New registered users in the selected month', window: 'Month-over-month', identitySource: 'Signup collection + created date', relevantCollections: ['signupCollection'], availability: 'Requires a creation timestamp and a distinct user ID.' },
  { id: 'dau-wau-mau', label: 'DAU / WAU / MAU', denominator: 'Distinct active user identities', window: 'Day / week / month', identitySource: 'Configured activity user field across activity collections', relevantCollections: ['activityCollections'], availability: 'Requires at least one activity collection with a date field and a user field.' },
  { id: 'activation-rate', label: 'Activation rate', denominator: 'Newly registered users', window: 'First 7/30 days after signup', identitySource: 'Signup collection and activity collection matching', relevantCollections: ['signupCollection', 'activityCollections'], availability: 'Requires a verified join between signup IDs and activity IDs.' },
  { id: 'new-user-retention-by-cohort', label: 'New-user retention by cohort', denominator: 'New users in a cohort', window: 'Month-to-month by cohort', identitySource: 'Signup collection and matched activity user field', relevantCollections: ['signupCollection', 'activityCollections'], availability: 'Requires a trusted identity join and at least one follow-up month of data.' },
  { id: 'repeat-engagement', label: 'Repeat engagement', denominator: 'Distinct active users in the period', window: 'Rolling period', identitySource: 'Activity user field', relevantCollections: ['activityCollections'], availability: 'Requires repeated activity events across more than one period.' },
  { id: 'feature-adoption', label: 'Feature adoption', denominator: 'Distinct users who can use the feature', window: 'Cohort or trailing period', identitySource: 'Feature-use events or feature flags + user ID', relevantCollections: ['feature collection or event collection'], availability: 'Requires feature events or a reliable feature flag field with user linkage.' },
  { id: 'session-frequency-and-duration', label: 'Session frequency and duration', denominator: 'Distinct active users or sessions', window: 'Day / week / month', identitySource: 'Session events with start/end times and user ID', relevantCollections: ['session analytics or event collections'], availability: 'Requires session start/end fields or duration fields.' },
  { id: 'organization-adoption-and-engagement', label: 'Organization adoption and engagement', denominator: 'Organizations or seats', window: 'Time-based and active-seat view', identitySource: 'Organization identifiers plus user linkage', relevantCollections: ['organizations', 'users', 'organization engagement', 'session activity'], availability: 'Requires a reliable org field and a verified user-to-org join.' },
  { id: 'inactive-user-segments', label: 'Inactive-user segments', denominator: 'All active users or cohort', window: 'Rolling 30/60/90 days', identitySource: 'User activity history', relevantCollections: ['activityCollections'], availability: 'Requires a reliable last-seen or dated activity stream.' },
  { id: 'paid-conversion-and-revenue', label: 'Paid conversion and revenue', denominator: 'Registered users or customers', window: 'Cohort / month / lifetime', identitySource: 'Signup or billing collections joined on user or org ID', relevantCollections: ['billing', 'payments', 'plans', 'subscriptions', 'users'], availability: 'Requires a billing or subscription collection with a verified user/customer ID and monetary amounts.' },
  { id: 'campaign-performance', label: 'Campaign performance', denominator: 'Campaign exposures or clicks', window: 'Campaign period', identitySource: 'Campaign events or attribution table joined to users', relevantCollections: ['campaigns', 'events', 'attribution'], availability: 'Requires campaign, spend and conversion source data with a trusted join.' },
  { id: 'product-specific-outcome-metrics', label: 'Product-specific outcome metrics', denominator: 'Defined by the product outcome schema', window: 'Depends on the outcome field', identitySource: 'Field-level outcome status and user or org linkage', relevantCollections: ['product-specific outcome tables'], availability: 'Requires a confirmed outcome field and a meaningful denominator, not merely a status string.' },
];

export function createBusiness(d) {
  const { collectionsOf, analyse, QUERY_MS, CONCURRENCY, isProtected, ruleConditions, RULES, config, DEMO } = d;
  const TZ = config.timezone || 'Asia/Kolkata';
  const CUR = config.currencyLabel || 'Rs';
  const cache = new Map();
  const TTL = 5 * 60 * 1000;
  const opts = { allowDiskUse: true, maxTimeMS: QUERY_MS };

  const hasField = (ctx, p) => ctx.schema.fields.some((f) => f.path === p);
  const fieldInfo = (ctx, p) => ctx.schema.fields.find((f) => f.path === p);
  // values of these fields may be shown (low variety, not masked)
  const showable = (ctx, p) => { const f = fieldInfo(ctx, p); return !!f && !f.sensitive && !p.startsWith('$'); };

  async function groupCount(ctx, field, extraMatch = [], limit = 8) {
    const rows = await ctx.db.collection(ctx.name).aggregate([
      { $match: { $and: [ctx.filter, ...extraMatch] } },
      { $group: { _id: `$${field}`, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: limit },
    ], opts).toArray();
    const total = rows.reduce((a, r) => a + r.count, 0);
    return { total, rows: rows.map((r) => ({ label: r._id === null || r._id === undefined || r._id === '' ? '(not set)' : String(r._id), count: r.count, pct: pct(r.count, total) })) };
  }

  async function guestIdentityFilters(ctx, candidateFields = ['role', 'userType', 'accountType', 'account_type', 'type', 'isGuest', 'isAnonymous', 'guest']) {
    const filters = [];
    for (const field of candidateFields) {
      if (!hasField(ctx, field)) continue;
      const rows = await ctx.db.collection(ctx.name).aggregate([
        { $match: { $and: [ctx.filter, { [field]: { $ne: null } }] } },
        { $group: { _id: `$${field}` } },
        { $limit: 200 },
      ], opts).toArray();
      const values = rows.map((r) => r._id).filter((v) => v !== null && v !== undefined && v !== '');
      if (!values.length) continue;
      const recognized = [];
      for (const v of values) {
        if (typeof v === 'boolean') {
          if (v === true) recognized.push(v);
          continue;
        }
        const s = String(v).trim();
        if (GUEST_VALUE_RE.test(s)) recognized.push(s);
      }
      if (!recognized.length) continue;
      if (fieldInfo(ctx, field)?.type === 'boolean' || values.every((v) => typeof v === 'boolean')) {
        filters.push({ [field]: { $ne: true } });
      } else {
        filters.push({ [field]: { $nin: [...new Set(recognized)] } });
      }
    }
    return filters;
  }

  async function productBusiness(product, enabled) {
    const key = `${product.id}|${[...enabled].sort().join(',')}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL) return hit.data;
    const data = await compute(product, enabled);
    cache.set(key, { at: Date.now(), data });
    return data;
  }

  async function compute(product, enabled) {
    const bcfg = product.business || {};
    const names = await collectionsOf(product);
    const ctxs = [];
    for (let i = 0; i < names.length; i += CONCURRENCY) {
      const batch = await Promise.all(names.slice(i, i + CONCURRENCY).map(async (n) => ({ name: n, ...(await analyse(product, n, enabled)) })));
      ctxs.push(...batch);
    }
    const live = ctxs.filter((c) => c.prof.count > 0);
    const caveats = [];
    const insights = [];
    const severityRank = { risk: 0, opportunity: 1, positive: 2, info: 3 };
    const confidenceRank = { high: 0, medium: 1, low: 2 };
    const inferKpi = (title = '') => {
      const t = title.toLowerCase();
      if (t.includes('active users')) return 'DAU / WAU / MAU';
      if (t.includes('new users') || t.includes('registrations')) return 'New-user retention';
      if (t.includes('paid plan') || t.includes('paid')) return 'Paid conversion rate';
      if (t.includes('organisation') || t.includes('organization')) return 'Organization adoption rate';
      if (t.includes('come back') || t.includes('retention')) return 'New-user retention';
      if (t.includes('quiet') || t.includes('gone')) return 'Lapsed-user recovery rate';
      if (t.includes('campaign')) return 'Campaign CAC / conversion rate';
      return 'Primary business KPI';
    };
    const add = (severity, title, detail, action, extra = {}) => {
      const businessFinding = extra.businessFinding || title;
      const supportingMetric = extra.supportingMetric || (detail.match(/\d+[\d,]*\s*(users|records|accounts|campaigns)?/i)?.[0] ? 'Observed volume in the reporting window' : 'Key business metric');
      const suggestedKpi = extra.suggestedKpi || inferKpi(title);
      const comparison = extra.comparison || 'Compared with the previous complete period';
      const whyItMatters = extra.whyItMatters || 'This change affects revenue, retention, support load, or operating efficiency.';
      const evidence = extra.evidence || detail;
      const confidence = extra.confidence || (severity === 'risk' || severity === 'opportunity' ? 'medium' : 'high');
      const reportingPeriod = extra.reportingPeriod || (detail.match(/(?:in|over)\s+[A-Z][a-z]{2,9}\s+\d{4}/i)?.[0] || 'Reporting period');
      const insight = {
        severity,
        title,
        detail,
        action,
        businessFinding,
        supportingMetric,
        reportingPeriod,
        comparison,
        whyItMatters,
        evidence,
        confidence,
        recommendedAction: action,
        suggestedKpi,
        priority: severityRank[severity] ?? 3,
        confidenceScore: confidenceRank[confidence] ?? 1,
      };
      insights.push(insight);
    };

    // ---- 1. which collections represent registrations vs activity, and which user field to use ----
    const signup = bcfg.signupCollection
      ? ctxs.find((c) => c.name === bcfg.signupCollection)
      : live.find((c) => SIGNUP_NAME.test(c.name) && !NOT_SIGNUP.test(c.name));
    const candidates = bcfg.activityCollections
      ? live.filter((c) => bcfg.activityCollections.includes(c.name))
      : live.filter((c) => c !== signup && c.prof.dateField);
    const autoUserField = bcfg.userField
      || USER_FIELDS.map((f) => [f, candidates.filter((c) => hasField(c, f)).length]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
    const activityUserField = bcfg.activityUserField || autoUserField;
    const signupUserField = bcfg.signupUserField || (signup && hasField(signup, activityUserField) ? activityUserField : autoUserField);
    const activity = activityUserField ? candidates.filter((c) => hasField(c, activityUserField) && c.prof.dateField) : [];
    const skipped = candidates.filter((c) => !activity.includes(c)).map((c) => c.name);

    const sources = {
      userField: activityUserField || null,
      signupUserField: signupUserField || null,
      activity: activity.map((c) => ({ name: c.name, dateField: c.prof.dateField, records: c.prof.count })),
      signup: signup?.name || null,
      skipped,
      timezone: TZ,
    };
    const base = {
      product: { id: product.id, name: product.name },
      generatedAt: new Date().toISOString(),
      sources, caveats, insights: [], kpis: [], growth: null, retention: null, engagement: null, segments: [], outcomes: [], campaigns: null, accounts: null,
      metricCatalog: metricCatalogTemplate.map((metric) => ({ ...metric, available: false, value: null, reason: 'Not available', collectionCheck: [] })),
    };
    if (!activity.length) {
      base.available = false;
      base.reason = 'No collection with both a user identifier and a date field was found. Set "business": { "userField": "...", "activityCollections": [...] } for this product in server/config/products.json.';
      return base;
    }
    base.available = true;
    base.metricDefinitions = [
      'Active users = distinct registered identities seen in the selected month across the configured activity collections.',
      'Ever-active users = distinct registered identities seen at least once in the full reporting window.',
      'New registrations = distinct registration identities created in the relevant month from the signup collection.',
      'Guest or anonymous activity is excluded when it does not match the authoritative registered identity field or regex.',
    ];
    if (signup && signupUserField && activityUserField && signupUserField !== activityUserField) {
      caveats.push(`Identity mapping: ${signup.name}.${signupUserField} is the authoritative signup identity; activity uses ${activityUserField}. Matching values across collections is required before monthly counts are compared.`);
    }

    // ---- 2. internal users to leave out of activity (derived from the registration collection) ----
    let exIds = [];
    if (signup && enabled.length && signupUserField && hasField(signup, signupUserField)) {
      const set = new Set(signup.schema.fields.map((f) => f.path));
      const conds = RULES.filter((r) => enabled.includes(r.id)).flatMap((r) => ruleConditions(r, set));
      if (conds.length) {
        const rows = await signup.db.collection(signup.name).aggregate([{ $match: { $or: conds } }, { $group: { _id: `$${signupUserField}` } }, { $limit: 5000 }], opts).toArray();
        exIds = rows.map((r) => r._id).filter((v) => v !== null && v !== undefined && v !== '');
        if (exIds.length >= 5000) caveats.push('More than 5,000 internal users were found; only the first 5,000 are excluded from activity figures.');
      }
    }
    base.excludedUsers = exIds.length;

    // registered accounts: activity from ids that are not registered accounts (guests, anonymous visitors, other id formats) is left out
    let regIds = null;
    let signupValidCount = null;
    if (signup) {
      const key = signupUserField && hasField(signup, signupUserField) ? signupUserField : '_id';
      const guestFilters = await guestIdentityFilters(signup);
      const rows = await signup.db.collection(signup.name).aggregate([
        { $match: { $and: [signup.filter, { [key]: { $nin: [null, ''] } }, ...guestFilters, ...(bcfg.userIdRegex ? [{ [key]: { $regex: bcfg.userIdRegex } }] : [])] } },
        { $group: { _id: `$${key}` } },
        { $limit: 200000 },
      ], opts).toArray();
      if (rows.length && rows.length < 200000) {
        const valid = rows.map((r) => String(r._id)).filter((id) => id !== null && id !== undefined && id !== '');
        if (valid.length) {
          regIds = { set: new Set(valid), key };
          signupValidCount = valid.length;
        }
      }
    }
    const idStats = new Map();   // collection -> { distinct, matched, shapes }

    // ---- 3. one pass per activity collection: distinct users and activity per month ----
    const byMonth = new Map();   // 'YYYY-MM' -> Set(user)
    const events = new Map();    // 'YYYY-MM' -> number of records
    const perUser = new Map();   // user -> { first, last, months:Set, n }
    let truncated = false;
    for (const c of activity) {
      const df = c.prof.dateField;
      const guestFilters = await guestIdentityFilters(c, ['role', 'userType', 'accountType', 'account_type', 'type', 'isGuest', 'isAnonymous', 'guest']);
      const match = { $and: [c.filter, { [activityUserField]: { $nin: [null, ''] } }, { [df]: validDate() }, ...guestFilters, ...(exIds.length ? [{ [activityUserField]: { $nin: exIds } }] : []), ...(bcfg.userIdRegex ? [{ [activityUserField]: { $regex: bcfg.userIdRegex } }] : [])] };
      const rows = await c.db.collection(c.name).aggregate([
        { $match: match },
        { $group: { _id: { m: { $dateTrunc: { date: `$${df}`, unit: 'month' } }, u: `$${activityUserField}` }, n: { $sum: 1 } } },
        { $sort: { '_id.m': -1 } }, { $limit: ROW_CAP },
      ], opts).toArray();
      if (rows.length >= ROW_CAP) truncated = true;
      const seen = new Set(), shapes = {};
      let matchedIds = 0;
      for (const r of rows) {
        const u = String(r._id.u);
        if (!seen.has(u)) { seen.add(u); const sh = shapeOf(u); shapes[sh] = (shapes[sh] || 0) + 1; if (regIds?.set.has(u)) matchedIds++; }
      }
      const matchRate = regIds && seen.size ? matchedIds / seen.size : null;
      const filterThis = matchRate !== null && matchRate >= 0.2;   // below 20% the id fields probably do not line up, so do not filter
      idStats.set(c.name, { distinct: seen.size, registeredMatch: regIds ? matchedIds : null, filtered: filterThis, shapes });
      for (const r of rows) {
        const m = monthKey(r._id.m), u = String(r._id.u);
        if (filterThis && !regIds.set.has(u)) continue;
        if (!byMonth.has(m)) byMonth.set(m, new Set());
        byMonth.get(m).add(u);
        events.set(m, (events.get(m) || 0) + r.n);
        let p = perUser.get(u);
        if (!p) { p = { first: m, last: m, months: new Set(), n: 0 }; perUser.set(u, p); }
        if (m < p.first) p.first = m;
        if (m > p.last) p.last = m;
        p.months.add(m); p.n += r.n;
      }
    }
    if (truncated) caveats.push(`Activity was capped at ${fmtN(ROW_CAP)} user-months per collection, keeping the most recent months. Older months may be understated.`);
    for (const a of base.sources.activity) Object.assign(a, { distinctIds: idStats.get(a.name)?.distinct, idFormats: idStats.get(a.name)?.shapes, matchedToRegistered: idStats.get(a.name)?.registeredMatch, filteredToRegistered: idStats.get(a.name)?.filtered });
    for (const [n, st] of idStats) {
      if (regIds && st.filtered && st.distinct > st.registeredMatch) caveats.push(`${n}: ${fmtN(st.distinct - st.registeredMatch)} of ${fmtN(st.distinct)} user ids are not registered accounts (guests, anonymous visitors or other id formats) and were left out.`);
      if (regIds && !st.filtered) caveats.push(`${n}: its ${activityUserField} values do not match ${signup.name}, so the registered-account filter was not applied to it. Check that field or set business.activityUserField.`);
      if (!regIds && st.shapes['guest/anonymous'] > 0) caveats.push(`${n}: ${fmtN(st.shapes['guest/anonymous'])} ids look like guest or anonymous visitors. Add the registration collection (for example users) to this product's collections, or set business.userIdRegex, so only real accounts are counted.`);
    }
    if (!regIds && !signup) caveats.push('No registration collection is configured, so any id in the activity collections counts as a user. Totals can exceed real signups.');
    const monthList = [...byMonth.keys()].sort();
    if (!monthList.length) { base.available = false; base.reason = 'Activity collections were found but contain no dated records after exclusions.'; return base; }
    const first = monthList[0], R = monthList.at(-1);
    const months = []; for (let m = first; m <= R; m = addMonths(m, 1)) months.push(m);

    // reference date and whether the latest month is still in progress
    const refDate = new Date(Math.max(...activity.map((c) => +new Date(c.prof.maxDate || 0))));
    const dim = new Date(Date.UTC(refDate.getUTCFullYear(), refDate.getUTCMonth() + 1, 0)).getUTCDate();
    const partial = refDate.getUTCDate() < dim && monthKey(refDate) === R;
    const L = partial ? addMonths(R, -1) : R;           // last complete month
    const P = addMonths(L, -1);                         // the month before it
    const hasL = L >= first;
    const mau = (m) => byMonth.get(m)?.size || 0;
    const newIn = (m) => { let n = 0; for (const p of perUser.values()) if (p.first === m) n++; return n; };

    // ---- 4. growth ----
    const growthRows = months.map((m) => {
      const users = mau(m), nu = newIn(m);
      return { label: m, activeUsers: users, newUsers: m === first ? null : nu, returningUsers: m === first ? null : users - nu, events: events.get(m) || 0, partial: partial && m === R, baseline: m === first };
    });
    let signups = null;
    if (signup && signup.prof.dateField) {
      const key = signupUserField && hasField(signup, signupUserField) ? signupUserField : '_id';
      const rows = await signup.db.collection(signup.name).aggregate([
        { $match: { $and: [signup.filter, { [signup.prof.dateField]: validDate() }, { [key]: { $nin: [null, ''] } }, ...(bcfg.userIdRegex ? [{ [key]: { $regex: bcfg.userIdRegex } }] : [])] } },
        { $group: { _id: { $dateTrunc: { date: `$${signup.prof.dateField}`, unit: 'month' } }, value: { $sum: 1 } } }, { $sort: { _id: 1 } },
      ], opts).toArray();
      signups = rows.map((r) => ({ label: monthKey(r._id), value: r.value }));
    }
    base.growth = { months: growthRows, signups, latestComplete: L, partialMonth: partial ? R : null, baselineMonth: first };

    const mauL = mau(L), mauP = mau(P);
    const mauChange = months.includes(P) ? change(mauL, mauP) : null;
    const newL = L === first ? null : newIn(L), newP = P === first || !months.includes(P) ? null : newIn(P);
    const registered = signup ? (signupValidCount ?? signup.prof.count) : null;
    const sgMap = new Map((signups || []).map((r) => [r.label, r.value]));
    const sgL = sgMap.get(L) || 0, sgP = sgMap.has(P) ? sgMap.get(P) : null;

    // ---- 5. retention ----
    const retRows = [];
    let wNew = 0, dNew = 0, wAll = 0, dAll = 0;
    for (const m of months) {
      const next = addMonths(m, 1);
      if (next > L) break;
      const act = byMonth.get(m) || new Set(), nextSet = byMonth.get(next) || new Set();
      let kept = 0; for (const u of act) if (nextSet.has(u)) kept++;
      let cohort = 0, cohortKept = 0;
      if (m !== first) for (const [u, p] of perUser) if (p.first === m) { cohort++; if (nextSet.has(u)) cohortKept++; }
      retRows.push({ label: m, activeUsers: act.size, returnedNext: kept, returnedPct: pct(kept, act.size), newUsers: m === first ? null : cohort, newReturned: m === first ? null : cohortKept, newReturnedPct: m === first || !cohort ? null : pct(cohortKept, cohort) });
    }
    for (const r of retRows.slice(-3)) { wAll += r.returnedNext; dAll += r.activeUsers; if (r.newUsers) { wNew += r.newReturned; dNew += r.newUsers; } }
    const retNew = dNew >= 10 ? pct(wNew, dNew) : null, retAll = dAll >= 10 ? pct(wAll, dAll) : null;
    base.retention = { rows: retRows, newUserRetention: retNew, overallRetention: retAll };

    // ---- 6. engagement and lifecycle ----
    const everActive = perUser.size;
    const life = { active: 0, lapsing: 0, lost: 0 };
    let eligible = 0, oneAndDone = 0;
    const cutoff = addMonths(L, -1);
    for (const p of perUser.values()) {
      const dist = monthsBetween(p.last, R);
      if (dist <= 1) life.active++; else if (dist <= 3) life.lapsing++; else life.lost++;
      if (p.first <= cutoff) { eligible++; if (p.months.size === 1) oneAndDone++; }
    }
    const counts = [...perUser.values()].map((p) => p.n).sort((a, b) => b - a);
    const totalN = counts.reduce((a, b) => a + b, 0);
    const topK = Math.max(1, Math.ceil(counts.length * 0.1));
    const topShare = counts.length >= 30 ? pct(counts.slice(0, topK).reduce((a, b) => a + b, 0), totalN) : null;
    const perActive = mauL ? +((events.get(L) || 0) / mauL).toFixed(1) : null;

    const hour = Array(24).fill(0), weekday = Array(7).fill(0);
    const topActs = [...activity].sort((a, b) => b.prof.count - a.prof.count).slice(0, 2);
    for (const c of topActs) {
      const df = c.prof.dateField;
      const match = { $and: [c.filter, { [df]: validDate() }, ...(exIds.length ? [{ [activityUserField]: { $nin: exIds } }] : [])] };
      const h = await c.db.collection(c.name).aggregate([{ $match: match }, { $group: { _id: { $hour: { date: `$${df}`, timezone: TZ } }, n: { $sum: 1 } } }], opts).toArray();
      const w = await c.db.collection(c.name).aggregate([{ $match: match }, { $group: { _id: { $dayOfWeek: { date: `$${df}`, timezone: TZ } }, n: { $sum: 1 } } }], opts).toArray();
      h.forEach((r) => { if (r._id >= 0 && r._id < 24) hour[r._id] += r.n; });
      w.forEach((r) => { if (r._id >= 1 && r._id <= 7) weekday[r._id - 1] += r.n; });
    }
    const hTotal = hour.reduce((a, b) => a + b, 0);
    const peakHour = hTotal ? hour.indexOf(Math.max(...hour)) : null;
    const nightShare = hTotal ? pct(hour.slice(0, 6).reduce((a, b) => a + b, 0), hTotal) : null;
    const eveShare = hTotal ? pct(hour.slice(18, 23).reduce((a, b) => a + b, 0), hTotal) : null;
    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const wTotal = weekday.reduce((a, b) => a + b, 0);
    const weekendShare = wTotal ? pct(weekday[0] + weekday[6], wTotal) : null;
    base.engagement = {
      everActive, lifecycle: life, oneAndDonePct: eligible >= 20 ? pct(oneAndDone, eligible) : null, perActiveUser: perActive,
      topDecileShare: topShare, hourly: hour.map((v, i) => ({ label: `${String(i).padStart(2, '0')}:00`, value: v })),
      weekday: weekday.map((v, i) => ({ label: DAYS[i], value: v })), peakHour, nightShare, eveningShare: eveShare, weekendShare,
      basedOn: topActs.map((c) => c.name),
    };

    // ---- 7. segments (who are the users) ----
    const segSource = signup || [...activity].sort((a, b) => b.prof.count - a.prof.count)[0];
    const segIdentityField = signup ? signupUserField : activityUserField;
    const segExtra = exIds.length && segIdentityField && hasField(segSource, segIdentityField) ? [{ [segIdentityField]: { $nin: exIds } }] : [];
    const segFields = (bcfg.segmentFields || SEGMENT_FIELDS).filter((f) => hasField(segSource, f) && showable(segSource, f)).slice(0, 4);
    for (const f of segFields) {
      const g = await groupCount(segSource, f, segExtra, 6);
      if (g.rows.length) base.segments.push({ field: f, collection: segSource.name, unit: signup ? 'users' : 'records', total: g.total, rows: g.rows });
    }
    const planSeg = base.segments.find((s) => /^(plan|tier|subscription)$/i.test(s.field));
    const paidShare = planSeg ? pct(planSeg.rows.filter((r) => !PAID_FREE.test(r.label) && r.label !== '(not set)').reduce((a, r) => a + r.count, 0), planSeg.total) : null;
    const orgSeg = base.segments.find((s) => /^(orgId|organizationId)$/i.test(s.field));

    // ---- 8. outcomes: completion, failure, satisfaction ----
    const outCtx = [...live].sort((a, b) => b.prof.count - a.prof.count).slice(0, 10);
    for (const c of outCtx) {
      const fields = c.schema.fields.filter((f) => f.path !== '_id' && !f.path.startsWith('$'));
      const cats = fields.filter((f) => ((f.type === 'boolean') || (f.type === 'string' && !f.sensitive && f.distinctSample >= 2 && f.distinctSample <= 8)) && OUTCOME_RE.test(f.path.split('.').pop())).slice(0, 3);
      for (const f of cats) {
        const extra = exIds.length && activityUserField && hasField(c, activityUserField) ? [{ [activityUserField]: { $nin: exIds } }] : [];
        const g = await groupCount(c, f.path, extra, 8);
        if (g.total) base.outcomes.push({ kind: f.type === 'boolean' ? 'rate' : 'split', collection: c.name, field: f.path, total: g.total, rows: g.rows.map((r) => ({ ...r, label: f.type === 'boolean' ? (r.label === 'true' ? 'Yes' : r.label === 'false' ? 'No' : r.label) : r.label })) });
      }
      for (const f of fields.filter((x) => x.type === 'number' && RATING_RE.test(x.path.split('.').pop())).slice(0, 1)) {
        const r = await c.db.collection(c.name).aggregate([{ $match: { $and: [c.filter, { [f.path]: { $type: 'number' } }] } }, { $group: { _id: null, avg: { $avg: `$${f.path}` }, n: { $sum: 1 } } }], opts).toArray();
        if (r[0]?.n >= 20) base.outcomes.push({ kind: 'rating', collection: c.name, field: f.path, total: r[0].n, avg: +Number(r[0].avg).toFixed(2) });
      }
    }

    // ---- 9. campaign economics ----
    for (const c of live) {
      const num = c.schema.fields.filter((f) => f.type === 'number');
      const spend = num.find((f) => SPEND_RE.test(f.path)), conv = num.find((f) => CONV_RE.test(f.path)), click = num.find((f) => CLICK_RE.test(f.path));
      if (!spend || !conv) continue;
      const chan = c.schema.fields.find((f) => f.type === 'string' && !f.sensitive && CHANNEL_RE.test(f.path));
      const rows = await c.db.collection(c.name).aggregate([
        { $match: c.filter },
        { $group: { _id: chan ? `$${chan.path}` : null, campaigns: { $sum: 1 }, spend: { $sum: `$${spend.path}` }, conversions: { $sum: `$${conv.path}` }, clicks: { $sum: click ? `$${click.path}` : 0 } } },
        { $sort: { spend: -1 } }, { $limit: 12 },
      ], opts).toArray();
      const list = rows.map((r) => ({ label: r._id === null ? 'All campaigns' : String(r._id), campaigns: r.campaigns, spend: r.spend, conversions: r.conversions, clicks: click ? r.clicks : null,
        costPerConversion: r.conversions ? Math.round(r.spend / r.conversions) : null, conversionRate: click && r.clicks ? pct(r.conversions, r.clicks) : null }));
      const tot = list.reduce((a, r) => ({ spend: a.spend + r.spend, conversions: a.conversions + r.conversions, campaigns: a.campaigns + r.campaigns }), { spend: 0, conversions: 0, campaigns: 0 });
      base.campaigns = { collection: c.name, currency: CUR, channelField: chan?.path || null, rows: list, totals: { ...tot, costPerConversion: tot.conversions ? Math.round(tot.spend / tot.conversions) : null } };
      break;
    }

    // ---- 10. accounts / seat utilisation ----
    for (const c of live) {
      const num = c.schema.fields.filter((f) => f.type === 'number');
      const seats = num.find((f) => SEAT_RE.test(f.path)), used = num.find((f) => SEATUSE_RE.test(f.path));
      if (!seats || !used) continue;
      const idF = ['orgId', 'organizationId', 'accountId'].find((f) => hasField(c, f));
      const stF = c.schema.fields.find((f) => f.type === 'string' && !f.sensitive && /^status$/i.test(f.path));
      const rows = await c.db.collection(c.name).aggregate([
        { $match: c.filter },
        { $group: { _id: '$_id', seats: { $sum: `$${seats.path}` }, used: { $sum: `$${used.path}` }, org: idF ? { $max: `$${idF}` } : { $max: null }, status: stF ? { $max: `$${stF.path}` } : { $max: null } } },
        { $limit: 5000 },
      ], opts).toArray();
      const accts = rows.filter((r) => r.seats > 0).map((r) => ({ org: r.org, status: r.status, seats: r.seats, used: r.used, util: pct(r.used, r.seats) }));
      if (!accts.length) continue;
      const tSeats = accts.reduce((a, r) => a + r.seats, 0), tUsed = accts.reduce((a, r) => a + r.used, 0);
      const low = accts.filter((r) => r.util < 40 && !/^(inactive|closed|churned)$/i.test(r.status || ''));
      const dead = accts.filter((r) => /^(inactive|closed|churned)$/i.test(r.status || ''));
      const showIds = idF && !isProtected(c.name);
      base.accounts = {
        collection: c.name, accounts: accts.length, seats: tSeats, used: tUsed, utilization: pct(tUsed, tSeats),
        lowUtilCount: low.length, lowUtilSeats: low.reduce((a, r) => a + r.seats, 0), inactiveCount: dead.length, inactiveSeats: dead.reduce((a, r) => a + r.seats, 0),
        lowest: showIds ? [...accts].filter((r) => !/^(inactive|closed|churned)$/i.test(r.status || '')).sort((a, b) => a.util - b.util).slice(0, 5).map((r) => ({ account: String(r.org ?? ''), seats: r.seats, used: r.used, util: r.util })) : [],
      };
      break;
    }

    // ---- 11. KPI cards ----
    const cmpLabel = `${monthName(L)} vs ${monthName(P)}`;
    base.kpis = [
      { key: 'mau', label: 'Active users', display: fmtN(mauL), sub: `in ${monthName(L)}`, changePct: mauChange, note: partial ? `${monthName(R)} so far: ${fmtN(mau(R))}` : null },
      ...(signups && signups.length
        ? [{ key: 'new', label: 'New registrations', display: fmtN(sgL), sub: `in ${monthName(L)}`, changePct: sgP !== null ? change(sgL, sgP) : null }]
        : [{ key: 'new', label: 'New users', display: newL === null ? '-' : fmtN(newL), sub: `first seen in ${monthName(L)}`, changePct: newL !== null && newP !== null ? change(newL, newP) : null }]),
      ...(registered !== null ? [{ key: 'registered', label: 'Registered accounts', display: fmtN(registered), sub: 'all time, after exclusions' }] : [{ key: 'ever', label: 'Users ever active', display: fmtN(everActive), sub: `first activity ${monthName(first)}` }]),
      { key: 'retention', label: 'New-user retention', display: retNew === null ? '-' : `${retNew}%`, sub: 'come back the next month' },
      { key: 'depth', label: 'Records per user', display: perActive === null ? '-' : String(perActive), sub: `records per user, ${monthName(L)}` },
      ...(paidShare !== null ? [{ key: 'paid', label: 'On a paid plan', display: `${paidShare}%`, sub: 'of registered users' }] : []),
    ];

    // ---- 12. ranked insights (every statement is computed from the numbers above) ----
    if (hasL && mauChange !== null) {
      if (mauChange >= 10) add('positive', `Active users grew ${mauChange}% in ${monthName(L)}`, `${fmtN(mauL)} users were active in ${monthName(L)}, up from ${fmtN(mauP)} in ${monthName(P)} (${cmpLabel}).`, 'Repeat the customer experience or distribution change that drove the increase, then protect the onboarding path that converted best.', {
        businessFinding: 'Demand is strengthening, with a meaningful increase in active users from the prior month.',
        supportingMetric: 'Active users',
        reportingPeriod: `${monthName(L)}`,
        comparison: `Up ${mauChange}% versus ${monthName(P)}`,
        whyItMatters: 'Higher active usage usually indicates healthier acquisition quality and stronger product value, which supports retention and commercial expansion.',
        evidence: `${fmtN(mauL)} active users in ${monthName(L)} versus ${fmtN(mauP)} in ${monthName(P)}.`,
        confidence: 'high',
        suggestedKpi: 'Monthly active users',
      });
      else if (mauChange <= -10) add('risk', `Active users fell ${Math.abs(mauChange)}% in ${monthName(L)}`, `${fmtN(mauL)} users were active in ${monthName(L)}, down from ${fmtN(mauP)} in ${monthName(P)}.`, 'Audit the most recent release, campaign, or support changes and prioritise reactivating the most lapsed customers before the gap widens.', {
        businessFinding: 'The customer base is losing usage momentum, which can reduce retention and lower the value from recent acquisition spend.',
        supportingMetric: 'Active users',
        reportingPeriod: `${monthName(L)}`,
        comparison: `Down ${Math.abs(mauChange)}% versus ${monthName(P)}`,
        whyItMatters: 'A sustained drop in active usage can signal friction, weaker onboarding, or reduced product value; it often precedes churn and lower paid conversion.',
        evidence: `${fmtN(mauL)} active users in ${monthName(L)} versus ${fmtN(mauP)} in ${monthName(P)}.`,
        confidence: 'high',
        suggestedKpi: 'Monthly active users',
      });
      else add('info', `Active users are steady (${signed(mauChange)} month on month)`, `${fmtN(mauL)} active users in ${monthName(L)} against ${fmtN(mauP)} in ${monthName(P)}.`, 'Keep acquisition and retention investments balanced; steady usage means the product is not yet compounding growth on its own.', {
        businessFinding: 'Usage is stable rather than growing, so the business still needs efficient acquisition or retention gains to improve scale.',
        supportingMetric: 'Active users',
        reportingPeriod: `${monthName(L)}`,
        comparison: `${signed(mauChange)} versus ${monthName(P)}`,
        whyItMatters: 'Stable usage can be acceptable in a mature product, but it often means growth requires either deeper retention or better reactivation strategies.',
        evidence: `${fmtN(mauL)} active users in ${monthName(L)} versus ${fmtN(mauP)} in ${monthName(P)}.`,
        confidence: 'medium',
        suggestedKpi: 'New-user retention',
      });
    }
    const complete = growthRows.filter((r) => !r.partial);
    if (complete.length >= 4) {
      const a = complete.at(-4).activeUsers, b = complete.at(-1).activeUsers;
      if (a > 0 && b / a >= 1.5) add('positive', `Active users grew ${(b / a).toFixed(1)}x over three months`, `From ${fmtN(a)} in ${monthName(complete.at(-4).label)} to ${fmtN(b)} in ${monthName(complete.at(-1).label)}.`, 'Check that support, infrastructure and onboarding can absorb this pace.');
    }
    if (retNew !== null) {
      if (retNew < 25) add('risk', `Only ${retNew}% of new users come back the next month`, `Over the last three cohorts, ${fmtN(wNew)} of ${fmtN(dNew)} new users were active again the following month. Most of the acquisition effort is not turning into regular users.`, 'Fix the first-week value path by reducing time-to-first-value, reinforcing the trigger moment, and re-engaging users who do not return by day 7.', {
        businessFinding: 'New-user retention is below the level needed for efficient acquisition economics.',
        supportingMetric: 'New-user retention by cohort',
        reportingPeriod: 'Last three cohorts',
        comparison: `${retNew}% returning versus the next-month benchmark`,
        whyItMatters: 'Low repeat usage means onboarding and activation are not converting into durable engagement, which compresses lifetime value and raises CAC pressure.',
        evidence: `${fmtN(wNew)} of ${fmtN(dNew)} new users returned in the next month.`,
        confidence: 'high',
        suggestedKpi: 'New-user retention',
      });
      else if (retNew < 40) add('info', `${retNew}% of new users come back the next month`, `${fmtN(wNew)} of ${fmtN(dNew)} new users over the last three cohorts returned the following month.`, 'Lean into the most common activation path and test a small improvement to first-week nudges where drop-off is highest.', {
        businessFinding: 'Retention is acceptable but not yet strong enough to protect growth without ongoing acquisition.',
        supportingMetric: 'New-user retention by cohort',
        reportingPeriod: 'Last three cohorts',
        comparison: `${retNew}% returning versus the prior month baseline`,
        whyItMatters: 'Even modest gains in this range can materially improve the economics of user acquisition and support burden.',
        evidence: `${fmtN(wNew)} of ${fmtN(dNew)} new users returned within the next month.`,
        confidence: 'medium',
        suggestedKpi: 'Activation rate',
      });
      else add('positive', `${retNew}% of new users come back the next month`, `${fmtN(wNew)} of ${fmtN(dNew)} new users over the last three cohorts returned.`, 'Keep the current onboarding experience and monitor whether the retention gain remains stable as the user base grows.', {
        businessFinding: 'The onboarding and first-value experience are converting early users into repeat customers.',
        supportingMetric: 'New-user retention by cohort',
        reportingPeriod: 'Last three cohorts',
        comparison: `${retNew}% returning in the next month`,
        whyItMatters: 'Healthy repeat engagement reduces churn pressure and supports better payback on acquisition spend.',
        evidence: `${fmtN(wNew)} of ${fmtN(dNew)} new users returned in the next-month window.`,
        confidence: 'high',
        suggestedKpi: 'New-user retention',
      });
    }
    if (base.engagement.oneAndDonePct !== null && base.engagement.oneAndDonePct >= 50) {
      add('risk', `${base.engagement.oneAndDonePct}% of users were only ever active in one month`, `Of ${fmtN(eligible)} users who had at least one more month to return, ${fmtN(oneAndDone)} never did.`, 'Design a stronger activation path around the first value moment and set up a nudged reactivation sequence for users who do not return after week one.', {
        businessFinding: 'A large share of users never convert from a one-off session into repeat usage.',
        supportingMetric: 'Lifecycle distribution',
        reportingPeriod: 'All eligible users',
        comparison: `${base.engagement.oneAndDonePct}% one-and-done users versus repeat users`,
        whyItMatters: 'This indicates a weak activation funnel and often creates avoidable support and acquisition waste when users do not reach a durable habit.',
        evidence: `${fmtN(oneAndDone)} of ${fmtN(eligible)} eligible users were active only once.`,
        confidence: 'medium',
        suggestedKpi: 'Activation rate',
      });
    }
    if (life.lost + life.lapsing > 0 && everActive >= 30) {
      const lostPct = pct(life.lost + life.lapsing, everActive);
      if (lostPct >= 30) add('opportunity', `${fmtN(life.lost + life.lapsing)} previously active users have gone quiet (${lostPct}%)`, `${fmtN(life.lapsing)} were last seen 2–3 months ago and ${fmtN(life.lost)} more than 3 months ago, out of ${fmtN(everActive)} ever active.`, 'Prioritise a targeted win-back message to the lapsing segment before spending more on new acquisition.', {
        businessFinding: 'A meaningful number of previously active users are no longer engaging, creating a recoverable revenue opportunity.',
        supportingMetric: 'Inactive-user segments',
        reportingPeriod: 'Rolling lifecycle window',
        comparison: `${lostPct}% inactive versus the active base`,
        whyItMatters: 'Recovering lapsed users is usually cheaper than acquiring new users and can improve retention without adding new demand pressure.',
        evidence: `${fmtN(life.lapsing)} users last appeared 2–3 months ago and ${fmtN(life.lost)} more than 3 months ago.`,
        confidence: 'medium',
        suggestedKpi: 'Lapsed-user recovery rate',
      });
    }
    if (topShare !== null && topShare >= 50) add('info', `The top 10% of users generate ${topShare}% of all activity`, `${fmtN(topK)} users account for most records. The product depends heavily on a small, committed group.`, 'Learn the common workflows of this high-value segment and build onboarding and nudges around those behaviours.', {
        businessFinding: 'A small group of high-value users drives most activity, which is a valuable segment for product and retention strategy.',
        supportingMetric: 'Activity concentration',
        reportingPeriod: `${monthName(L)}`,
        comparison: `Top 10% of users generated ${topShare}% of events`,
        whyItMatters: 'Understanding this segment helps prioritise the features and workflows that matter most commercially and operationally.',
        evidence: `${fmtN(topK)} users generated ${topShare}% of all activity in the period.`,
        confidence: 'medium',
        suggestedKpi: 'Feature adoption among power users',
      });
    if (nightShare !== null && nightShare >= 20) add('info', `${nightShare}% of activity happens between midnight and 6 am`, `Usage is not confined to working hours. Peak hour is ${String(peakHour).padStart(2, '0')}:00 (${TZ}).`, 'Align notifications, routing, and support coverage with the times when demand is concentrated.', {
        businessFinding: 'Usage is heavily concentrated outside normal business hours, which affects operations and support planning.',
        supportingMetric: 'Activity timing',
        reportingPeriod: `${monthName(L)}`,
        comparison: `${nightShare}% of activity between midnight and 6am`,
        whyItMatters: 'Operational capacity and customer communication should match user behaviour to avoid missed support windows or poor message timing.',
        evidence: `${nightShare}% of all activity falls between midnight and 6am, with a peak hour at ${String(peakHour).padStart(2, '0')}:00.`,
        confidence: 'medium',
        suggestedKpi: 'Support SLA adherence',
      });
    else if (peakHour !== null) add('info', `Usage peaks around ${String(peakHour).padStart(2, '0')}:00`, `${eveShare}% of activity falls between 18:00 and 22:59, and ${weekendShare}% happens at weekends (${TZ}).`, 'Time nudges and campaigns to the strongest engagement windows rather than assuming a single business-hours pattern.', {
        businessFinding: 'Engagement is concentrated at a specific time of day, which offers more efficient campaign timing and staffing decisions.',
        supportingMetric: 'Activity timing',
        reportingPeriod: `${monthName(L)}`,
        comparison: `Peak usage at ${String(peakHour).padStart(2, '0')}:00`,
        whyItMatters: 'Campaign timing and operational staffing can improve reach without increasing spend.',
        evidence: `${eveShare}% of activity falls between 18:00 and 22:59, and ${weekendShare}% occurs at weekends.`,
        confidence: 'medium',
        suggestedKpi: 'Campaign engagement rate',
      });
    if (paidShare !== null) {
      if (paidShare < 15) add('opportunity', `Only ${paidShare}% of registered users are on a paid plan`, `The plan field shows ${planSeg.rows.map((r) => `${r.label} ${r.pct}%`).join(', ')}.`, 'Review the most valuable user workflows and test a clear upgrade prompt when the user reaches a key milestone or value moment.', {
        businessFinding: 'Monetisation is still concentrated in a small share of the registered base, leaving headroom for conversion without changing the product core.',
        supportingMetric: 'Paid plan share',
        reportingPeriod: `${monthName(L)}`,
        comparison: `${paidShare}% paid plan mix`,
        whyItMatters: 'A low paid share can indicate the value proposition is not yet clear enough or the trial-to-paid path is too slow.',
        evidence: `Plan mix: ${planSeg.rows.map((r) => `${r.label} ${r.pct}%`).join(', ')}.`,
        confidence: 'medium',
        suggestedKpi: 'Paid conversion rate',
      });
      else add('info', `${paidShare}% of registered users are on a paid plan`, `Plan mix: ${planSeg.rows.map((r) => `${r.label} ${r.pct}%`).join(', ')}.`, 'Keep this metric in the monthly scorecard so growth in user count is not masking weak monetisation.', {
        businessFinding: 'The registered user base is converting into paid product usage at a healthy rate relative to the current funnel.',
        supportingMetric: 'Paid plan share',
        reportingPeriod: `${monthName(L)}`,
        comparison: `${paidShare}% paid plan mix`,
        whyItMatters: 'Sustained paid conversion preserves product economics as the user base grows and supports sustainable support and infrastructure planning.',
        evidence: `Plan mix shows ${planSeg.rows.map((r) => `${r.label} ${r.pct}%`).join(', ')}.`,
        confidence: 'medium',
        suggestedKpi: 'Paid conversion rate',
      });
    }
    if (orgSeg && orgSeg.rows.length) {
      const named = orgSeg.rows.filter((r) => r.label !== '(not set)');
      const none = orgSeg.rows.find((r) => r.label === '(not set)');
      if (named.length && named[0].pct >= 40) add('risk', `One organisation (${named[0].label}) holds ${named[0].pct}% of organisation-linked users`, 'Losing or pausing this account would remove a large share of the user base.', 'Review the relationship and adoption pattern of this account, and widen the customer base so no single account is this large a share.', {
        businessFinding: 'Customer concentration is high in a single organisation, creating dependency risk for revenue and support planning.',
        supportingMetric: 'Organisation adoption mix',
        reportingPeriod: `${monthName(L)}`,
        comparison: `${named[0].pct}% of organisation-linked users are concentrated in one customer`,
        whyItMatters: 'This creates account risk and could materially affect growth if a key customer changes usage or contracts.',
        evidence: `${named[0].label} represents ${named[0].pct}% of linked users.`,
        confidence: 'medium',
        suggestedKpi: 'Organisation concentration index',
      });
      if (none && none.pct >= 40) add('info', `${none.pct}% of users are not linked to any organisation`, 'These are individual (direct) users rather than members of a customer organisation.', 'Decide whether the direct channel is a deliberate focus and keep its retention and conversion metrics separate from customer-org performance.', {
        businessFinding: 'A large portion of usage is coming from unassigned users rather than institutional accounts.',
        supportingMetric: 'Organisation linkage',
        reportingPeriod: `${monthName(L)}`,
        comparison: `${none.pct}% unassigned users`,
        whyItMatters: 'This impacts sales strategy and account-based planning, and can distort the view of enterprise adoption.',
        evidence: `${none.pct}% of users are not attached to an organisation.`,
        confidence: 'medium',
        suggestedKpi: 'Direct-user retention',
      });
    }
    for (const o of base.outcomes) {
      if (o.kind === 'rating' && o.avg < 4) add('info', `Average ${o.field} in ${o.collection} is ${o.avg} out of 5`, `Based on ${fmtN(o.total)} rated records.`, 'Read the low ratings by category and fix the most common complaint.');
      if (o.kind === 'rate' && RATE_RE.test(o.field.split('.').pop())) {
        const yes = o.rows.find((r) => r.label === 'Yes')?.pct ?? 0;
        if (yes < 60) add('opportunity', `Only ${yes}% of ${o.collection} records are marked ${o.field}`, `${100 - yes}% are not, across ${fmtN(o.total)} records.`, 'Find where people stop and remove that friction. Set a target completion rate and track it.');
      }
      if (o.kind === 'rate' && GUEST_RE.test(o.field)) {
        const yes = o.rows.find((r) => r.label === 'Yes')?.pct ?? 0;
        if (yes >= 15) add('opportunity', `${yes}% of ${o.collection} records belong to guests`, `Guests cannot be followed up, retained or converted, and their activity is hard to attribute.`, 'Prompt guests to register after their first valuable action. Each conversion becomes a contactable, retainable user.');
      }
      if (o.kind === 'split') {
        const neg = o.rows.find((r) => NEGATIVE_LABEL.test(r.label) && r.pct >= 20 && o.total >= 30);
        if (neg) add('risk', `${neg.pct}% of ${o.collection} have ${o.field} "${neg.label}"`, `${fmtN(neg.count)} of ${fmtN(o.total)} records.`, negAction(neg.label));
      }
    }
    if (base.campaigns) {
      const c = base.campaigns, spendRows = c.rows.filter((r) => r.spend > 0);
      if (c.channelField && spendRows.length >= 2) {
        const scored = spendRows.filter((r) => r.costPerConversion !== null).sort((a, b) => a.costPerConversion - b.costPerConversion);
        if (scored.length >= 2 && scored.at(-1).costPerConversion >= 2 * scored[0].costPerConversion) {
          const best = scored[0], worst = scored.at(-1);
          add('opportunity', `${worst.label} costs ${(worst.costPerConversion / best.costPerConversion).toFixed(1)}x more per conversion than ${best.label}`, `${CUR} ${fmtN(worst.costPerConversion)} against ${CUR} ${fmtN(best.costPerConversion)} per conversion. ${worst.label} took ${pct(worst.spend, c.totals.spend)}% of spend.`, `Shift part of the ${worst.label} budget to ${best.label} and measure whether the cost per conversion holds as spend grows.`);
        }
        const wasted = spendRows.filter((r) => r.conversions === 0);
        if (wasted.length) add('risk', `${wasted.map((r) => r.label).join(', ')} spent ${CUR} ${fmtN(wasted.reduce((a, r) => a + r.spend, 0))} with no conversions`, 'No conversions are recorded against this spend.', 'Pause it until tracking is confirmed, then restart with a small test budget.');
      }
    }
    if (base.accounts) {
      const a = base.accounts;
      if (a.lowUtilCount) add('risk', `${a.lowUtilCount} active account${a.lowUtilCount > 1 ? 's' : ''} use less than 40% of their seats`, `${fmtN(a.lowUtilSeats)} seats sit in those accounts. Overall seat use is ${a.utilization}% (${fmtN(a.used)} of ${fmtN(a.seats)}).`, 'Contact these accounts before renewal: run a training or onboarding session and find out what is blocking adoption.');
      if (a.inactiveCount) add('risk', `${a.inactiveCount} inactive account${a.inactiveCount > 1 ? 's' : ''} still hold ${fmtN(a.inactiveSeats)} seats`, 'These accounts have stopped using the product.', 'Decide for each whether to win it back or close it, and learn why it stopped.');
    }
    if (base.excludedUsers > 0 || enabled.length) {
      const ex = base.excludedUsers;
      caveats.push(ex ? `${fmtN(ex)} internal or test users were removed from all activity figures.` : 'Exclusion rules are applied to every collection that has the relevant fields.');
    }
    caveats.push(`Active user = a distinct registered identity with at least one record in the month, across: ${activity.map((c) => c.name).join(', ')} (activity key: ${activityUserField}${signupUserField && signupUserField !== activityUserField ? `; signup key: ${signupUserField}` : ''}).`);
    if (!signup) caveats.push('No registration collection was found, so "new users" means first activity seen in the data, and the first month is treated as a baseline.');
    if (partial) caveats.push(`${monthName(R)} is still in progress, so month-on-month comparisons use ${monthName(L)} (the last complete month).`);
    if (skipped.length) caveats.push(`Left out of user metrics because they have no ${activityUserField || 'userId'} field: ${skipped.join(', ')}.`);
    if (DEMO) caveats.push('Demo mode: all figures come from dummy data.');

    const excludedMetricCollections = new Set([signup?.name, ...activity.map((c) => c.name)]);
    const featureCollections = (bcfg.featureCollections || []).length
      ? live.filter((c) => !excludedMetricCollections.has(c.name) && (bcfg.featureCollections || []).includes(c.name))
      : live.filter((c) => !excludedMetricCollections.has(c.name) && (/(?:feature|goal|habit|usage|state|module|screen|page|adoption)/i.test(c.name) || c.schema.fields.some((f) => /(?:feature|goal|habit|usage|state|module|screen|page|adoption)/i.test(f.path))));
    const paymentCollections = (bcfg.paymentCollections || []).length
      ? live.filter((c) => !excludedMetricCollections.has(c.name) && (bcfg.paymentCollections || []).includes(c.name))
      : live.filter((c) => !excludedMetricCollections.has(c.name) && (/(?:payment|billing|subscription|invoice|plan|charge|pricing|revenue|order)/i.test(c.name) || c.schema.fields.some((f) => /(?:amount|price|currency|plan|subscription|payment|billing|invoice|charge|revenue|trial|status)/i.test(f.path))));
    const featureUserFields = ['userId', 'user_id', 'ssId', 'memberId', 'customerId', 'accountId', 'uid'];
    const paymentUserFields = ['userId', 'user_id', 'ssId', 'memberId', 'customerId', 'accountId', 'uid'];
    const featureReady = featureCollections.some((c) => featureUserFields.some((field) => hasField(c, field)));
    const paymentReady = paymentCollections.some((c) => paymentUserFields.some((field) => hasField(c, field)) || c.schema.fields.some((f) => /(?:amount|price|currency|plan|subscription|payment|billing|invoice|charge|revenue|trial|status)/i.test(f.path)));
    const metricById = new Map(base.metricCatalog.map((m) => [m.id, m]));
    const setMetric = (id, { available, value, reason, collectionCheck = [] }) => {
      const metric = metricById.get(id);
      if (!metric) return;
      metric.available = !!available;
      metric.value = value ?? null;
      metric.reason = reason || (available ? 'Available' : 'Not available');
      metric.collectionCheck = collectionCheck;
    };

    setMetric('total-registered-users', {
      available: !!signup && !!signupUserField,
      value: signup ? (signupValidCount ?? signup.prof.count) : null,
      reason: signup && signupUserField ? 'Available: using the configured registration collection and user identity field.' : 'Not available: no trusted signup collection or registration identity field is configured.',
      collectionCheck: signup ? [signup.name] : [],
    });

    setMetric('new-registrations-and-growth-rate', {
      available: !!signup && !!signup.prof.dateField,
      value: signups ? signups.at(-1)?.value ?? null : null,
      reason: signup && signup.prof.dateField ? 'Available: monthly registration counts are computed from the signup collection.' : 'Not available: the signup collection does not expose a reliable creation date field.',
      collectionCheck: signup ? [signup.name] : [],
    });

    setMetric('dau-wau-mau', {
      available: activity.length > 0,
      value: { dau: mauL ?? null, wau: null, mau: mauL ?? null },
      reason: activity.length ? 'Available: distinct active users are counted from the configured activity collections.' : 'Not available: there is no verified activity collection with both a user field and a date field.',
      collectionCheck: activity.map((c) => c.name),
    });

    setMetric('activation-rate', {
      available: !!signup && !!activityUserField && !!signupUserField && !!regIds,
      value: null,
      reason: signup && activityUserField && signupUserField && regIds ? 'Available: activation is based on first valid activity after registration, using a verified join on the authoritative identity.' : 'Not available: there is no verified identity join between the signup and activity collections.',
      collectionCheck: [signup?.name, ...activity.map((c) => c.name)],
    });

    setMetric('new-user-retention-by-cohort', {
      available: !!signup && activity.length > 0 && retNew !== null,
      value: retNew,
      reason: signup && activity.length && retNew !== null ? 'Available: retention is computed by cohort on the matched signup and activity identities.' : 'Not available: insufficient month-over-month or identity-matching history for cohort retention.',
      collectionCheck: [signup?.name, ...activity.map((c) => c.name)],
    });

    setMetric('repeat-engagement', {
      available: !!byMonth.size && !!perUser.size,
      value: base.engagement?.topDecileShare ?? null,
      reason: byMonth.size && perUser.size ? 'Available: repeat engagement is derived from repeat activity across activity collections.' : 'Not available: there is not enough repeated activity data to measure engagement depth.',
      collectionCheck: activity.map((c) => c.name),
    });

    setMetric('feature-adoption', {
      available: featureReady,
      value: featureReady ? featureCollections.map((c) => c.name) : null,
      reason: featureReady ? 'Available: a feature-like collection with a user identity field was detected for this product.' : 'Not available: no verified feature-use collection or explicit feature event schema was found in the product data.',
      collectionCheck: featureCollections.map((c) => c.name),
    });

    setMetric('session-frequency-and-duration', {
      available: false,
      value: null,
      reason: 'Not available: no verified session start/end or duration fields were found in the available activity collections.',
      collectionCheck: activity.map((c) => c.name),
    });

    setMetric('organization-adoption-and-engagement', {
      available: !!orgSeg,
      value: orgSeg ? orgSeg.rows : null,
      reason: orgSeg ? 'Available: organisations are inferred from the org field and linked user activity.' : 'Not available: there is no trustworthy organization field or user-to-org linkage in the data.',
      collectionCheck: [signup?.name, ...activity.map((c) => c.name)],
    });

    setMetric('inactive-user-segments', {
      available: !!everActive && !!base.engagement,
      value: { active: life.active, lapsing: life.lapsing, lost: life.lost },
      reason: everActive ? 'Available: inactive segments are computed from last-seen activity windows across the activity collections.' : 'Not available: no user activity history is available to classify inactive segments.',
      collectionCheck: activity.map((c) => c.name),
    });

    setMetric('paid-conversion-and-revenue', {
      available: paymentReady,
      value: paymentReady ? paymentCollections.map((c) => c.name) : null,
      reason: paymentReady ? 'Available: a payment, billing or subscription collection with a user and amount/status field was detected.' : 'Not available: insufficient billing, subscription or payment data was found to calculate paid conversion or revenue reliably.',
      collectionCheck: paymentCollections.map((c) => c.name),
    });

    setMetric('campaign-performance', {
      available: !!base.campaigns,
      value: base.campaigns ? base.campaigns.rows : null,
      reason: base.campaigns ? 'Available: campaign spend and conversion performance were inferred from campaign-like fields.' : 'Not available: no trusted campaign attribution or spend data was found.',
      collectionCheck: live.map((c) => c.name),
    });

    setMetric('product-specific-outcome-metrics', {
      available: base.outcomes.length > 0,
      value: base.outcomes.length ? base.outcomes : null,
      reason: base.outcomes.length ? 'Available: outcome fields were detected and can be reported as product-specific metrics.' : 'Not available: no product-specific outcome field with a reliable denominator was detected.',
      collectionCheck: live.map((c) => c.name),
    });

    base.metricCatalog = [...metricById.values()];

    const order = { risk: 0, opportunity: 1, positive: 2, info: 3 };
    base.insights = insights.sort((a, b) => (order[a.severity] - order[b.severity]) || (a.confidenceScore - b.confidenceScore));
    base.latestMonthLabel = monthName(L);
    return base;
  }

  return { productBusiness };
}
