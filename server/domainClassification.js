export const DOMAIN_ORDER = [
  { id: 'customer-acquisition-and-growth', label: 'Customer acquisition and growth' },
  { id: 'user-engagement-and-retention', label: 'User engagement and retention' },
  { id: 'feature-adoption-and-product-usage', label: 'Feature adoption and product usage' },
  { id: 'organization-and-enterprise-adoption', label: 'Organization and enterprise adoption' },
  { id: 'subscriptions-payments-and-monetization', label: 'Subscriptions, payments and monetization' },
  { id: 'wellness-outcomes-and-satisfaction', label: 'Wellness outcomes and satisfaction' },
  { id: 'campaign-and-marketing-performance', label: 'Campaign and marketing performance' },
  { id: 'customer-support-and-feedback', label: 'Customer support and feedback' },
  { id: 'operational-performance', label: 'Operational performance' },
  { id: 'system-or-configuration-data', label: 'System / configuration data or collections not suitable for business analysis' },
];

const DOMAIN_LABELS = Object.fromEntries(DOMAIN_ORDER.map((d) => [d.id, d.label]));

function normalizePath(path = '') {
  return String(path).trim().toLowerCase();
}

function matchesAny(input, regexes = []) {
  return regexes.some((re) => re.test(input));
}

function hasRelationship(fields, required = []) {
  const lower = fields.map((f) => normalizePath(f.path));
  return required.every((tokens) => tokens.some((token) => lower.some((p) => p.includes(token))));
}

const DOMAIN_PATTERNS = {
  'customer-acquisition-and-growth': [/signup|registration|registered|join|trial|lead|referral|source|channel|utm|acquisition|conversion|install|onboard|prospect/i],
  'user-engagement-and-retention': [/session|event|visit|engagement|retention|active|return|frequency|cohort|lifecycle|lastseen|duration|streak|attendance/i],
  'feature-adoption-and-product-usage': [/feature|module|usage|adoption|screen|page|action|click|view|impression|navigat|menu|event/i],
  'organization-and-enterprise-adoption': [/organization|org|tenant|team|workspace|enterprise|seat|license|account|member|workspace/i],
  'subscriptions-payments-and-monetization': [/subscription|plan|billing|payment|amount|price|currency|invoice|charge|renewal|order|receipt|refund|trial/i],
  'wellness-outcomes-and-satisfaction': [/wellness|mood|stress|sleep|habit|score|nps|csat|satisfaction|outcome|symptom|emotion|sentiment|checkin/i],
  'campaign-and-marketing-performance': [/campaign|marketing|ad|creative|channel|source|medium|spend|impression|click|conversion|utm|launch/i],
  'customer-support-and-feedback': [/ticket|issue|support|feedback|chat|conversation|case|resolution|help|csat|message|comment/i],
  'operational-performance': [/latency|error|uptime|incident|queue|sla|throughput|performance|retry|availability|health|status|cpu|memory|response/i],
  'system-or-configuration-data': [/system|config|setting|schema|metadata|audit|cache|environment|template|permission|role|admin|global/i],
};

export function classifyCollectionDomain({ name, fields = [], productConfig = {} }) {
  const cfg = productConfig.business || productConfig;
  const lowerName = normalizePath(name || '');
  const fieldPaths = fields.map((f) => normalizePath(f.path));
  const hasDateField = fieldPaths.some((p) => /date|time|at|created|updated|timestamp|started|ended/.test(p));
  const hasUserField = fieldPaths.some((p) => /user|member|customer|account|client|profile|owner|subscriber|patient|student/.test(p));

  const manualReviewCollections = Array.isArray(cfg.manualReviewCollections) ? cfg.manualReviewCollections : [];
  const exactDomainMap = cfg.collectionDomains || cfg.domainMap || {};
  const exact = Object.entries(exactDomainMap).find(([pattern, domainId]) => {
    if (!pattern || !domainId) return false;
    if (pattern === name) return true;
    try { return new RegExp(pattern, 'i').test(name); } catch { return false; }
  });

  if (exact) {
    const [, domainId] = exact;
    const id = String(domainId).trim();
    return { domainId: id, label: DOMAIN_LABELS[id] || id, manualReview: false, confidence: 'product-config', reason: `Mapped by product configuration.`, evidence: [] };
  }

  const manualReviewMatch = manualReviewCollections.some((pattern) => {
    if (!pattern) return false;
    if (pattern === name) return true;
    try { return new RegExp(pattern, 'i').test(name); } catch { return false; }
  });
  if (manualReviewMatch) {
    return { domainId: 'manual-review', label: 'Manual review needed', manualReview: true, confidence: 'manual-override', reason: 'This collection is explicitly set for manual review in the product config.', evidence: [] };
  }

  const systemLike = /(system|config|settings|schema|metadata|audit|auditlog|cache|session|tmp|temp|log|global_)/i.test(lowerName)
    || fieldPaths.some((p) => /(config|setting|schema|metadata|cache|audit|session)/i.test(p));

  const scores = Object.entries(DOMAIN_PATTERNS).map(([domainId, patterns]) => {
    let score = 0;
    const evidence = [];
    const nameMatch = matchesAny(lowerName, patterns);
    const fieldMatch = fieldPaths.some((path) => matchesAny(path, patterns));
    if (nameMatch) { score += 3; evidence.push('name'); }
    if (fieldMatch) { score += 4; evidence.push('field'); }

    if (domainId === 'customer-acquisition-and-growth' && hasDateField && hasUserField) score += 2;
    if (domainId === 'user-engagement-and-retention' && hasDateField) score += 2;
    if (domainId === 'new' && hasDateField) score += 0;
    if (domainId === 'feature-adoption-and-product-usage' && fieldPaths.some((p) => /feature|screen|module|event|page|action|click|view|impression/.test(p))) score += 2;
    if (domainId === 'organization-and-enterprise-adoption' && fieldPaths.some((p) => /org|team|tenant|seat|license|workspace|member|account/.test(p))) score += 2;
    if (domainId === 'subscriptions-payments-and-monetization' && fieldPaths.some((p) => /plan|subscription|amount|price|currency|payment|billing|invoice|refund/.test(p))) score += 3;
    if (domainId === 'wellness-outcomes-and-satisfaction' && fieldPaths.some((p) => /mood|score|rating|wellness|satisfaction|outcome|stress|sleep/.test(p))) score += 2;
    if (domainId === 'campaign-and-marketing-performance' && fieldPaths.some((p) => /campaign|spend|source|channel|utm|creative|impression|click/.test(p))) score += 2;
    if (domainId === 'customer-support-and-feedback' && fieldPaths.some((p) => /ticket|support|feedback|issue|chat|message|comment/.test(p))) score += 2;
    if (domainId === 'operational-performance' && fieldPaths.some((p) => /latency|error|uptime|queue|health|response|cpu|memory/.test(p))) score += 2;
    if (domainId === 'system-or-configuration-data' && (systemLike || fieldPaths.some((p) => /config|setting|schema|metadata|audit|cache|permission/.test(p)))) score += 4;

    return { id: domainId, score, evidence, label: DOMAIN_LABELS[domainId] || domainId };
  });

  const ranked = scores.sort((a, b) => b.score - a.score);
  const [best, second] = ranked;

  if (best.score <= 2 && !systemLike) {
    return { domainId: 'manual-review', label: 'Manual review needed', manualReview: true, confidence: 'uncertain', reason: 'Schema evidence was too weak to classify the collection.', evidence: ranked.slice(0, 3).map((d) => `${d.label}: ${d.score}`) };
  }

  if (best.id === 'system-or-configuration-data' && systemLike) {
    return { domainId: 'system-or-configuration-data', label: best.label, manualReview: false, confidence: 'high', reason: 'Schema and naming patterns indicate system or configuration data.', evidence: ranked.slice(0, 3).map((d) => `${d.label}: ${d.score}`) };
  }

  const ambiguous = second && best.score - second.score < 2 && best.score < 8 && !systemLike;
  if (ambiguous) {
    return { domainId: 'manual-review', label: 'Manual review needed', manualReview: true, confidence: 'uncertain', reason: `The collection has mixed signals between ${best.label} and ${second.label}.`, evidence: ranked.slice(0, 3).map((d) => `${d.label}: ${d.score}`) };
  }

  return { domainId: best.id, label: best.label, manualReview: false, confidence: best.score >= 7 ? 'high' : 'medium', reason: `Schema evidence points to ${best.label}.`, evidence: ranked.slice(0, 3).map((d) => `${d.label}: ${d.score}`) };
}
