// Fictional demo data (seeded, so it is identical on every run). No real records.
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261020);
const rint = (a, b) => a + Math.floor(r() * (b - a + 1));
const pick = (a) => a[Math.floor(r() * a.length)];
const pickW = (items, w) => {
  let t = w.reduce((a, b) => a + b, 0) * r();
  for (let i = 0; i < items.length; i++) { t -= w[i]; if (t <= 0) return items[i]; }
  return items.at(-1);
};
const HOURS = [...Array(24).keys()];
// Activity growth Dec 2025 .. Oct 2026 (October stops at the 15th)
const MONTH_W = [0.2, 0.3, 0.4, 0.5, 0.7, 1.1, 1.0, 1.6, 3.0, 4.6, 1.5];
function when(hourW) {
  const m = pickW([...MONTH_W.keys()], MONTH_W);
  const days = m === 10 ? 15 : new Date(Date.UTC(2025, 11 + m + 1, 0)).getUTCDate();
  const hour = hourW ? pickW(HOURS, hourW) : rint(0, 23);
  return new Date(Date.UTC(2025, 11 + m, rint(1, days), hour, rint(0, 59), rint(0, 59)));
}
const slot = (h) => (h < 6 ? 'Late night' : h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening');
const NAMES = ['Anu', 'Ravi', 'Meera', 'Arjun', 'Divya', 'Kiran', 'Sneha', 'Vishnu', 'Lakshmi', 'Hari', 'Nila', 'Akash', 'Maya', 'Sanjay'];
const DOMAINS = ['gmail.com', 'yahoo.com', 'outlook.com', 'example.org'];
const id = (p, n) => `${p}${String(n).padStart(5, '0')}`;

function makeUsers(prefix, n, { orgs = false, extra } = {}) {
  const users = [];
  for (let i = 1; i <= n; i++) {
    const internal = i <= Math.round(n * 0.06);
    const guest = !internal && r() < 0.3;
    const u = { _id: id(prefix, i), userId: id('u_', i), createdAt: when() };
    if (!guest) {
      u.email = internal ? `dev${i}@zenturiotech.com` : `${pick(NAMES).toLowerCase()}${i}@${pick(DOMAINS)}`;
      u.userName = internal ? `Team Member ${i}` : `${pick(NAMES)} ${pick(NAMES)}`;
    }
    u.isGuest = guest;
    if (orgs) {
      if (internal) u.orgId = 'ORG-006';
      else if (!guest || r() < 0.3) { const o = pickW([null, 'ORG-001', 'ORG-003', 'ORG-004', 'ORG-005', 'ORG-007', 'ORG-006'], [48, 10, 9, 7, 13, 5, 2]); if (o) u.orgId = o; }
    }
    u.plan = pickW(['free', 'pro', 'enterprise'], [80, 12, 8]);
    u.device = { os: pickW(['Android', 'iOS', 'Web'], [55, 25, 20]) };
    users.push({ ...u, ...(extra ? extra(u) : {}), _w: internal ? 2.5 : 1 });
  }
  users.push({ _id: id(prefix, n + 1), userId: 'u_test_01', email: 'tester1@gmail.com', userName: 'test user 1', isGuest: false, plan: 'free', createdAt: when(), device: { os: 'Web' }, _w: 14 });
  users.push({ _id: id(prefix, n + 2), userId: 'u_test_02', email: 'tester2@gmail.com', userName: 'demo account', isGuest: false, plan: 'free', createdAt: when(), device: { os: 'Web' }, _w: 14 });
  return users;
}
const strip = (u) => { const { _w, ...rest } = u; return rest; };
const who = (users) => { const u = pickW(users, users.map((x) => x._w)); return { userId: u.userId, ...(u.email ? { userEmail: u.email } : {}), ...(u.orgId ? { orgId: u.orgId } : {}) }; };

export function buildDemoData() {
  // ---------- SereinSoul ----------
  const su = makeUsers('su', 700, { orgs: true });
  const lateW = HOURS.map((h) => (h < 6 ? 2.2 : h < 9 ? 1 : h < 22 ? 1.4 : 1.8));
  const moodBy = (h) => (h < 6
    ? pickW(['Stressed', 'Anxious', 'Sad', 'Happy', 'Calm'], [46, 20, 15, 10, 9])
    : pickW(['Happy', 'Stressed', 'Calm', 'Sad', 'Anxious'], [34, 24, 22, 11, 9]));
  const moodLogs = Array.from({ length: 6000 }, (_, i) => {
    const d = when(lateW);
    return { _id: id('ml', i + 1), ...who(su), sentiment: moodBy(d.getUTCHours()), timeOfDay: slot(d.getUTCHours()), createdAt: d };
  });
  const chat = Array.from({ length: 1800 }, (_, i) => {
    const mood = pickW(['Happy', 'Stressed', 'Calm', 'Sad', 'Anxious'], [30, 29, 18, 13, 10]);
    const distress = ['Stressed', 'Sad', 'Anxious'].includes(mood);
    return {
      _id: id('cs', i + 1), sessionId: `CS-${1000 + i}`, ...who(su), mood,
      topic: pickW(['work stress', 'sleep', 'relationships', 'finances', 'academics', 'general'], [28, 18, 16, 14, 12, 12]),
      messageCount: Math.max(2, Math.round(4 + r() * r() * 30)),
      outcome: r() < (distress ? 0.16 : 0.88) ? 'helpful' : 'not_helpful',
      device: { os: pickW(['Android', 'iOS', 'Web'], [55, 25, 20]) }, createdAt: when(),
    };
  });
  const journal = Array.from({ length: 600 }, (_, i) => {
    const test = r() < 0.07;
    return {
      _id: id('jn', i + 1), ...who(su),
      title: test ? pick(['test', 'Test entry', 'asdf', 'demo note']) : pick(['Good day', 'Feeling low', 'Exam stress', 'Gratitude list', 'Weekend plans', 'Work pressure', 'Small win']),
      ...(r() < 0.9 ? { wordCount: rint(8, 420) } : {}), hasVoice: r() < 0.12, createdAt: when(),
    };
  });
  const patients = ['u_00010', 'u_00023', 'u_00041', 'u_00057', 'u_00066', 'u_00082', 'u_00099'];
  const bookings = Array.from({ length: 90 }, (_, i) => ({
    _id: id('bk', i + 1), userId: i < 52 ? patients[0] : pick(patients),
    status: pickW(['completed', 'missed', 'cancelled'], [31, 63, 6]), sessionType: pickW(['video', 'chat'], [70, 30]), createdAt: when(),
  }));
  const seats = { 'ORG-001': [150, 'active'], 'ORG-002': [100, 'inactive'], 'ORG-003': [120, 'active'], 'ORG-004': [90, 'active'], 'ORG-005': [140, 'active'], 'ORG-006': [200, 'active'], 'ORG-007': [60, 'active'], 'ORG-008': [100, 'inactive'] };
  const orgAccounts = Object.entries(seats).map(([orgId, [s, status]], i) => ({
    _id: id('og', i + 1), orgId, orgName: `Demo Organization ${i + 1}`, seats: s, activeUsers: status === 'inactive' ? 0 : Math.round(s * (0.55 + r() * 0.35)), status, createdAt: when(),
  }));

  // ---------- AI Maveli ----------
  const mu = makeUsers('mu', 450, { extra: () => ({ language: pickW(['Malayalam', 'Hindi', 'Tamil', 'English'], [45, 25, 15, 15]), level: pickW(['beginner', 'intermediate', 'advanced'], [60, 30, 10]) }) });
  const conversations = Array.from({ length: 2600 }, (_, i) => ({
    _id: id('mc', i + 1), ...who(mu), language: pickW(['Malayalam', 'Hindi', 'Tamil', 'English'], [45, 25, 15, 15]),
    topic: pickW(['greetings', 'food', 'travel', 'shopping', 'work', 'family'], [22, 18, 16, 16, 14, 14]),
    durationSec: rint(40, 1500), ...(r() < 0.55 ? { rating: pickW([1, 2, 3, 4, 5], [4, 6, 15, 35, 40]) } : {}), createdAt: when(),
  }));
  const lessons = Array.from({ length: 1200 }, (_, i) => ({
    _id: id('ls', i + 1), ...who(mu), lessonId: `L-${rint(1, 60)}`, title: pick(['Basic greetings', 'Numbers', 'At the market', 'Ordering food', 'Asking directions', 'Family words']),
    completed: r() < 0.58, score: r() < 0.9 ? rint(30, 100) : '', createdAt: when(),
  }));
  const feedback = Array.from({ length: 300 }, (_, i) => ({
    _id: id('fb', i + 1), ...who(mu), category: pickW(['praise', 'feature request', 'bug'], [45, 35, 20]), rating: pickW([1, 2, 3, 4, 5], [5, 7, 14, 34, 40]), createdAt: when(),
  }));

  // ---------- Partner Portal ----------
  const campaigns = Array.from({ length: 40 }, (_, i) => {
    const test = i < 5;
    return {
      _id: id('cp', i + 1), campaignId: test ? `CAMP-TEST${i + 1}` : `CAMP-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
      name: test ? `Test campaign ${i + 1}` : pick(['Mindful October', 'Student Wellness Week', 'Corporate Calm', 'Festival Offer', 'Referral Push']) + ` ${i}`,
      channel: pickW(['email', 'social', 'events', 'partners'], [30, 35, 15, 20]), status: pickW(['active', 'paused', 'ended'], [35, 15, 50]),
      spend: test ? 0 : rint(2000, 90000), clicks: rint(0, 4000), conversions: rint(0, 260), createdAt: when(),
    };
  });
  const features = ['chat', 'mood-checkin', 'journal', 'buddy', 'garden', 'challenges', 'reading', 'bookings', 'audio', 'reports'];
  const flags = Array.from({ length: 25 }, (_, i) => ({
    _id: id('ff', i + 1), feature: `${features[i % features.length]}-${Math.floor(i / features.length) + 1}`, accessLevel: 'global', globalStatus: 'enabled',
    paywallEnabled: false, trialEnabled: false, trialDays: 0, updatedAt: when(),
  }));
  const audit = Array.from({ length: 1500 }, (_, i) => {
    const internal = r() < 0.5;
    return {
      _id: id('au', i + 1), action: pickW(['login', 'export_report', 'update_flag', 'invite_user', 'view_dashboard'], [40, 10, 6, 14, 30]),
      userEmail: internal ? `dev${rint(1, 40)}@zenturiotech.com` : `${pick(NAMES).toLowerCase()}${rint(1, 300)}@${pick(DOMAINS)}`,
      orgId: internal ? 'ORG-006' : pick(['ORG-001', 'ORG-003', 'ORG-004', 'ORG-005', 'ORG-007']), createdAt: when(),
    };
  });

  return {
    sereinsoul_demo: {
      serein_users: su.map(strip), serein_chat_sessions: chat, serein_mood_logs: moodLogs,
      serein_journal_entries: journal, serein_session_bookings: bookings, serein_org_accounts: orgAccounts,
    },
    maveli_demo: { maveli_users: mu.map(strip), maveli_conversations: conversations, maveli_lessons: lessons, maveli_feedback: feedback },
    portal_demo: { portal_campaigns: campaigns, portal_feature_flags: flags, portal_audit_logs: audit },
  };
}
