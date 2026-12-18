import { fmt } from './report.js';

const monthName = (key) => new Date(`${key}-01T00:00:00Z`).toLocaleString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const C = { green: '#2E7D5B', red: '#C0392B', blue: '#2F5D8A', amber: '#C77D0A', grey: '#8896A6' };
const pctText = (v) => (v === null || v === undefined ? '-' : `${v}%`);

// Business sections of the product report. Plain language, numbers first, every section ends in what to do.
export function businessBlocks(b) {
  if (!b.available) return [{ type: 'h1', text: 'Business insights' }, { type: 'note', text: b.reason }];
  const out = [];
  const { growth, retention, engagement, segments, outcomes, campaigns, accounts } = b;

  // 1. Executive Business Overview
  out.push({ type: 'h1', text: '1. Executive Business Overview' });
  out.push({ type: 'kpis', items: b.kpis.slice(0, 5).map((k) => ({
    label: k.label, value: k.display,
    sub: k.changePct !== null && k.changePct !== undefined ? `${k.changePct >= 0 ? '+' : ''}${k.changePct}% vs previous month` : k.sub,
    subColor: k.changePct !== null && k.changePct !== undefined ? (k.changePct >= 0 ? C.green : C.red) : undefined,
  })) });
  if (b.insights.length) {
    out.push({ type: 'h2', text: 'What stands out' }, { type: 'insights', items: b.insights.slice(0, 5) });
  }

  // 2. Growth and Customer Acquisition
  const complete = growth.months.filter((m) => !m.partial);
  out.push({ type: 'h1', text: '2. Growth and Customer Acquisition' });
  if (complete.length >= 2) {
    out.push({ type: 'line', title: 'Active users per month', points: complete.map((m) => ({ label: m.label, value: m.activeUsers })),
      caption: `Distinct users with at least one record in the month.${growth.partialMonth ? ` ${monthName(growth.partialMonth)} is still in progress and not shown.` : ''}` });
  }
  const split = complete.filter((m) => !m.baseline).slice(-8);
  if (split.length >= 2) {
    out.push({ type: 'bars', title: 'Where each month\'s active users came from', aName: 'New users', bName: 'Returning users', aColor: C.green, bColor: C.blue,
      rows: split.map((m) => ({ label: monthName(m.label), a: m.newUsers, b: m.returningUsers })) });
  }
  if (growth.signups && growth.signups.length >= 2) {
    out.push({ type: 'line', title: 'New registrations per month', points: growth.signups.slice(-18), caption: `From the ${b.sources.signup} collection. The latest month may be incomplete.` });
  }

  // 3. Customer Retention and Lifecycle
  out.push({ type: 'h1', text: '3. Customer Retention and Lifecycle' });
  if (retention.rows.length) {
    out.push({ type: 'table',
      cols: [{ label: 'Month', w: 70 }, { label: 'Active users', w: 75 }, { label: 'Back next month', w: 90 }, { label: '% back', w: 60, badIf: (v) => v !== '-' && parseFloat(v) < 25 }, { label: 'New users', w: 70 }, { label: 'New, back next', w: 80 }, { label: '% new back', w: 60, badIf: (v) => v !== '-' && parseFloat(v) < 25 }],
      rows: retention.rows.slice(-8).map((r) => [monthName(r.label), fmt(r.activeUsers), fmt(r.returnedNext), pctText(r.returnedPct), r.newUsers === null ? '-' : fmt(r.newUsers), r.newReturned === null ? '-' : fmt(r.newReturned), pctText(r.newReturnedPct)]) });
  }
  const lc = engagement.lifecycle, total = lc.active + lc.lapsing + lc.lost || 1;
  out.push({ type: 'hbars', title: `Where everyone who has ever been active stands today (${fmt(engagement.everActive)} users)`,
    rows: [
      { label: 'Active (last 2 months)', value: lc.active, color: C.green, display: `${fmt(lc.active)} (${Math.round((lc.active / total) * 100)}%)` },
      { label: 'Lapsing (2-3 months ago)', value: lc.lapsing, color: C.amber, display: `${fmt(lc.lapsing)} (${Math.round((lc.lapsing / total) * 100)}%)` },
      { label: 'Lost (over 3 months ago)', value: lc.lost, color: C.red, display: `${fmt(lc.lost)} (${Math.round((lc.lost / total) * 100)}%)` },
    ] });
  const facts = [];
  if (engagement.perActiveUser !== null) facts.push(`Each active user generated ${engagement.perActiveUser} records in ${b.latestMonthLabel}.`);
  if (engagement.topDecileShare !== null) facts.push(`The most active 10% of users generate ${engagement.topDecileShare}% of all activity.`);
  if (engagement.oneAndDonePct !== null) facts.push(`${engagement.oneAndDonePct}% of users who had the chance to return were only ever active in one month.`);
  if (facts.length) out.push({ type: 'bullets', items: facts });
  if (engagement.hourly.some((h) => h.value)) {
    out.push({ type: 'line', title: `Activity by hour of day (${b.sources.timezone})`, points: engagement.hourly, caption: `Based on ${engagement.basedOn.join(', ')}. Peak hour: ${String(engagement.peakHour).padStart(2, '0')}:00. ${pctText(engagement.nightShare)} of activity is between midnight and 6 am; ${pctText(engagement.weekendShare)} is at weekends.` });
    out.push({ type: 'hbars', title: 'Activity by day of week', color: C.blue, rows: engagement.weekday.map((d) => ({ label: d.label, value: d.value })) });
  }

  // 4. Product and Feature Performance
  if (segments.length || outcomes.length) {
    out.push({ type: 'h1', text: '4. Product and Feature Performance' });
    if (segments.length) {
      for (const s of segments) {
        out.push({ type: 'hbars', title: `${s.field} (share of ${s.unit}, ${fmt(s.total)} in total)`, color: C.blue, rows: s.rows.map((r) => ({ label: r.label, value: r.count, display: `${r.pct}%` })) });
      }
    }
    if (outcomes.length) {
      const bullets = [];
      for (const o of outcomes) {
        if (o.kind === 'rating') { bullets.push(`${o.collection}: average ${o.field} is ${o.avg} (${fmt(o.total)} rated records).`); continue; }
        out.push({ type: 'hbars', title: `${o.collection}: ${o.field} (${fmt(o.total)} records)`, color: C.blue, rows: o.rows.map((r) => ({ label: r.label, value: r.count, display: `${r.pct}%` })) });
      }
      if (bullets.length) out.push({ type: 'bullets', items: bullets });
    }
  }

  // 5. Organization and Enterprise Performance
  if (accounts) {
    out.push({ type: 'h1', text: '5. Organization and Enterprise Performance' });
    out.push({ type: 'kpis', items: [
      { label: 'Accounts', value: fmt(accounts.accounts) }, { label: 'Seats in use', value: `${accounts.utilization}%`, sub: `${fmt(accounts.used)} of ${fmt(accounts.seats)}` },
      { label: 'Under 40% used', value: fmt(accounts.lowUtilCount), sub: `${fmt(accounts.lowUtilSeats)} seats` }, { label: 'Inactive accounts', value: fmt(accounts.inactiveCount), sub: `${fmt(accounts.inactiveSeats)} seats` },
    ] });
    if (accounts.lowest.length) {
      out.push({ type: 'table', cols: [{ label: 'Lowest seat use (active accounts)', w: 200 }, { label: 'Seats', w: 80 }, { label: 'In use', w: 80 }, { label: 'Use %', w: 80, badIf: (v) => parseFloat(v) < 40 }],
        rows: accounts.lowest.map((a) => [a.account, fmt(a.seats), fmt(a.used), `${a.util}%`]) });
    }
  }

  // 6. Monetization and Revenue
  if (campaigns || accounts) {
    out.push({ type: 'h1', text: '6. Monetization and Revenue' });
    if (campaigns) {
      const cur = campaigns.currency;
      out.push({ type: 'h2', text: `Campaign efficiency (${campaigns.collection})` });
      out.push({ type: 'table',
        cols: [{ label: campaigns.channelField || 'Group', w: 90 }, { label: 'Campaigns', w: 60 }, { label: `Spend (${cur})`, w: 85 }, { label: 'Conversions', w: 70 }, { label: `Cost / conversion`, w: 90 }, { label: 'Conv. rate', w: 65 }],
        rows: [...campaigns.rows, { label: 'Total', campaigns: campaigns.totals.campaigns, spend: campaigns.totals.spend, conversions: campaigns.totals.conversions, costPerConversion: campaigns.totals.costPerConversion, conversionRate: null }]
          .map((r) => [r.label, fmt(r.campaigns), fmt(r.spend), fmt(r.conversions), r.costPerConversion === null ? '-' : `${cur} ${fmt(r.costPerConversion)}`, pctText(r.conversionRate)]) });
    }
    if (accounts) {
      out.push({ type: 'h2', text: 'Commercial adoption by account' });
      out.push({ type: 'hbars', title: 'Seat utilisation', color: C.blue, rows: accounts.lowest.slice(0, 5).map((a) => ({ label: a.account, value: a.util, display: `${a.util}%` })) });
    }
  }

  // 7. Customer Outcomes and Satisfaction
  if (outcomes.length) {
    out.push({ type: 'h1', text: '7. Customer Outcomes and Satisfaction' });
    const bullets = [];
    for (const o of outcomes) {
      if (o.kind === 'rating') { bullets.push(`${o.collection}: average ${o.field} is ${o.avg} (${fmt(o.total)} rated records).`); continue; }
      out.push({ type: 'hbars', title: `${o.collection}: ${o.field} (${fmt(o.total)} records)`, color: C.blue, rows: o.rows.map((r) => ({ label: r.label, value: r.count, display: `${r.pct}%` })) });
    }
    if (bullets.length) out.push({ type: 'bullets', items: bullets });
  }

  // 8. Business Risks and Opportunities
  const riskAndOpportunity = [...b.insights.filter((i) => i.severity === 'risk'), ...b.insights.filter((i) => i.severity === 'opportunity')].slice(0, 7);
  out.push({ type: 'h1', text: '8. Business Risks and Opportunities' });
  out.push({ type: 'insights', items: riskAndOpportunity.length ? riskAndOpportunity : [{ severity: 'info', title: 'No notable risks or opportunities', detail: 'Nothing crossed the reporting thresholds this period.', action: 'Keep monitoring.' }] });

  // 9. Recommended Management Actions
  const acts = [...b.insights.filter((i) => i.severity === 'risk'), ...b.insights.filter((i) => i.severity === 'opportunity')].slice(0, 7);
  out.push({ type: 'h1', text: '9. Recommended Management Actions' });
  out.push({ type: 'bullets', items: acts.length ? acts.map((i) => `${i.title}. ${i.action}`) : ['No risks or opportunities crossed the reporting thresholds this period. Keep monitoring retention and active users.'] });
  return out;
}

export function businessMethod(b) {
  if (!b.available) return [];
  return [
    { type: 'h1', text: 'Appendix B: business calculation methods' },
    { type: 'bullets', items: [
      'Active users, new users and retention are counted from distinct user ids. Only totals are shown; no user is identified anywhere in this report.',
      'New-user retention: of the users first seen in a month, the share who are active again the next month, averaged over the last three eligible months.',
      'Lifecycle: Active = seen in the last 2 months of data; Lapsing = last seen 2-3 months ago; Lost = more than 3 months ago.',
      ...(b.metricDefinitions || []),
      ...b.caveats,
    ] },
  ];
}

export function businessCompareBlocks(list) {
  const out = [{ type: 'h1', text: '1. Business scorecard' }];
  const ok = list.filter((p) => p.available);
  if (ok.length) {
    const kpi = (p, key) => p.kpis.find((k) => k.key === key);
    out.push({ type: 'table',
      cols: [{ label: 'Product', w: 120 }, { label: 'Active users', w: 75 }, { label: 'vs prev. month', w: 80, badIf: (v) => v.startsWith('-') }, { label: 'New-user retention', w: 95, badIf: (v) => v !== '-' && parseFloat(v) < 25 }, { label: 'Gone quiet', w: 70 }],
      rows: ok.map((p) => {
        const m = kpi(p, 'mau'), lc = p.lifecycle, quiet = lc ? Math.round(((lc.lapsing + lc.lost) / ((lc.active + lc.lapsing + lc.lost) || 1)) * 100) : null;
        return [p.name, m?.display ?? '-', m?.changePct == null ? '-' : `${m.changePct >= 0 ? '+' : ''}${m.changePct}%`, pctText(p.retention), quiet === null ? '-' : `${quiet}%`];
      }) });
  }
  for (const p of list) {
    out.push({ type: 'h2', text: p.name });
    if (!p.available) { out.push({ type: 'note', text: p.reason }); continue; }
    out.push({ type: 'insights', items: p.topInsights.length ? p.topInsights : [{ severity: 'info', title: 'No notable findings', detail: 'Nothing crossed the reporting thresholds.', action: 'Keep monitoring.' }] });
  }
  return out;
}
