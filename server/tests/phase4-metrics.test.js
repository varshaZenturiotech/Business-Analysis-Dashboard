import test from 'node:test';
import assert from 'node:assert/strict';
import { createBusiness } from '../business.js';

test('business metric catalog exposes reusable metrics and marks unsupported ones as not available', async () => {
  const product = {
    id: 'sereinsoul',
    name: 'SereinSoul',
    business: {
      signupCollection: 'users',
      signupUserField: 'ssId',
      activityUserField: 'userId',
      activityCollections: ['session_analytics'],
      userIdRegex: '^ss_',
      segmentFields: ['plan'],
    },
  };

  const users = [
    { _id: 'u1', ssId: 'ss_001', createdAt: new Date('2026-09-01T00:00:00Z'), plan: 'free' },
    { _id: 'u2', ssId: 'ss_002', createdAt: new Date('2026-09-10T00:00:00Z'), plan: 'paid' },
  ];

  const sessionRows = [
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'ss_001' }, n: 1 },
    { _id: { m: new Date('2026-09-10T00:00:00Z'), u: 'ss_002' }, n: 2 },
  ];

  const db = {
    collection(name) {
      return {
        aggregate(pipeline) {
          const rows = name === 'users' ? users : sessionRows;
          if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id === '$ssId')) {
            return { toArray: async () => users.map((u) => ({ _id: u.ssId })) };
          }
          if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id.m)) {
            return { toArray: async () => rows };
          }
          if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id === '$plan')) {
            return { toArray: async () => [
              { _id: 'free', count: 1 },
              { _id: 'paid', count: 1 },
            ] };
          }
          return { toArray: async () => [] };
        },
      };
    },
  };

  const analyse = async (productConfig, name) => {
    const isUsers = name === 'users';
    const schema = {
      fields: isUsers
        ? [
            { path: 'ssId', type: 'string', sensitive: false },
            { path: 'createdAt', type: 'date', sensitive: false },
            { path: 'plan', type: 'string', sensitive: false },
          ]
        : [
            { path: 'userId', type: 'string', sensitive: false },
            { path: 'date', type: 'date', sensitive: false },
          ],
    };
    return {
      name,
      db,
      schema,
      filter: {},
      prof: {
        count: isUsers ? users.length : sessionRows.length,
        dateField: isUsers ? 'createdAt' : 'date',
        maxDate: new Date('2026-09-30T00:00:00Z'),
      },
    };
  };

  const { productBusiness } = createBusiness({
    collectionsOf: async () => ['users', 'session_analytics'],
    analyse,
    QUERY_MS: 30000,
    CONCURRENCY: 1,
    isProtected: () => false,
    ruleConditions: () => [],
    RULES: [],
    config: { timezone: 'UTC' },
    DEMO: false,
  });

  const result = await productBusiness(product, []);

  const registered = result.metricCatalog.find((m) => m.id === 'total-registered-users');
  const activation = result.metricCatalog.find((m) => m.id === 'activation-rate');
  const paid = result.metricCatalog.find((m) => m.id === 'paid-conversion-and-revenue');

  assert.ok(registered);
  assert.equal(registered.available, true);
  assert.equal(registered.value, 2);
  assert.ok(activation);
  assert.equal(activation.available, true);
  assert.ok(paid);
  assert.equal(paid.available, false);
  assert.match(paid.reason, /Not available|insufficient/i);
});

test('non-SereinSoul products use product-specific identity fields instead of assuming ssId', async () => {
  const product = {
    id: 'partner-portal',
    name: 'Partner Portal',
    business: {
      signupCollection: 'customers',
      signupUserField: 'customerId',
      activityUserField: 'memberId',
      activityCollections: ['portal_activity'],
      userIdRegex: '^P-',
    },
  };

  const customers = [
    { _id: 'c1', customerId: 'P-101', createdAt: new Date('2026-09-01T00:00:00Z') },
    { _id: 'c2', customerId: 'P-102', createdAt: new Date('2026-09-10T00:00:00Z') },
    { _id: 'c3', customerId: 'guest-99', createdAt: new Date('2026-09-12T00:00:00Z') },
  ];

  const activityRows = [
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'P-101' }, n: 1 },
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'P-102' }, n: 3 },
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'guest-99' }, n: 1 },
  ];

  const db = {
    collection(name) {
      return {
        aggregate(pipeline) {
          const rows = name === 'customers' ? customers : activityRows;
          const applyMatch = (row) => {
            const matchStage = pipeline.find((stage) => stage.$match);
            if (!matchStage) return true;
            const filters = matchStage.$match.$and || [];
            const userRule = filters.find((cond) => cond.memberId || cond.customerId);
            const userField = userRule ? Object.keys(userRule)[0] : null;
            if (userField && userRule[userField].$regex) {
              const value = String(row?._id?.u ?? row?.[userField] ?? row?.customerId ?? '');
              return new RegExp(userRule[userField].$regex, userRule[userField].$options || '').test(value);
            }
            return true;
          };
          if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id === '$customerId')) {
            return { toArray: async () => customers.filter((u) => /^P-/.test(String(u.customerId))).map((u) => ({ _id: u.customerId })) };
          }
          if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id.m)) {
            return { toArray: async () => rows.filter(applyMatch) };
          }
          return { toArray: async () => [] };
        },
      };
    },
  };

  const analyse = async (productConfig, name) => {
    const isCustomers = name === 'customers';
    const schema = {
      fields: isCustomers
        ? [
            { path: 'customerId', type: 'string', sensitive: false },
            { path: 'createdAt', type: 'date', sensitive: false },
          ]
        : [
            { path: 'memberId', type: 'string', sensitive: false },
            { path: 'date', type: 'date', sensitive: false },
          ],
    };
    return {
      name,
      db,
      schema,
      filter: {},
      prof: {
        count: isCustomers ? customers.length : activityRows.length,
        dateField: isCustomers ? 'createdAt' : 'date',
        maxDate: new Date('2026-09-30T00:00:00Z'),
      },
    };
  };

  const { productBusiness } = createBusiness({
    collectionsOf: async () => ['customers', 'portal_activity'],
    analyse,
    QUERY_MS: 30000,
    CONCURRENCY: 1,
    isProtected: () => false,
    ruleConditions: () => [],
    RULES: [],
    config: { timezone: 'UTC' },
    DEMO: false,
  });

  const result = await productBusiness(product, []);
  const registeredMetric = result.metricCatalog.find((m) => m.id === 'total-registered-users');
  assert.equal(result.sources.signupUserField, 'customerId');
  assert.equal(result.sources.userField, 'memberId');
  assert.ok(registeredMetric);
  assert.equal(registeredMetric.available, true);
  assert.equal(registeredMetric.value, 2);
  assert.equal(result.growth.months.find((m) => m.label === '2026-09')?.activeUsers, 2);
});

test('approved retention, feature and payment collections expand business KPIs without inventing data', async () => {
  const product = {
    id: 'sereinsoul',
    name: 'SereinSoul',
    business: {
      signupCollection: 'users',
      signupUserField: 'ssId',
      activityUserField: 'userId',
      activityCollections: ['analytics_events', 'session_analytics'],
      userIdRegex: '^ss_',
      segmentFields: ['plan'],
    },
  };

  const users = [
    { _id: 'u1', ssId: 'ss_001', createdAt: new Date('2026-09-01T00:00:00Z') },
    { _id: 'u2', ssId: 'ss_002', createdAt: new Date('2026-09-02T00:00:00Z') },
  ];

  const analyticsEvents = [
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'ss_001' }, n: 1 },
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'ss_002' }, n: 2 },
  ];

  const userFeatureStates = [
    { userId: 'ss_001', featureKey: 'goal_tracking', trialStartDate: new Date('2026-09-01Z'), trialEndDate: new Date('2026-09-30Z') },
    { userId: 'ss_001', featureKey: 'profile_dashboard', trialStartDate: new Date('2026-09-01Z'), trialEndDate: new Date('2026-09-30Z') },
    { userId: 'ss_002', featureKey: 'goal_tracking', trialStartDate: new Date('2026-09-01Z'), trialEndDate: new Date('2026-09-30Z') },
  ];

  const paymentEvents = [
    { userId: 'ss_001', planKey: 'premium', status: 'active', startedAt: new Date('2026-09-03Z') },
    { userId: 'ss_002', planKey: 'premium', status: 'active', startedAt: new Date('2026-09-04Z') },
  ];

  const paymentTickets = [
    { userId: 'ss_001', planKey: 'premium', amountPaid: 299, status: 'paid' },
    { userId: 'ss_002', planKey: 'premium', amountPaid: 399, status: 'paid' },
  ];

  const goals = [
    { userId: 'ss_001', status: 'completed', progress: 100 },
    { userId: 'ss_002', status: 'in_progress', progress: 60 },
  ];

  const habits = [
    { userId: 'ss_001', completed: true, frequency: 'daily' },
    { userId: 'ss_001', completed: true, frequency: 'daily' },
    { userId: 'ss_002', completed: false, frequency: 'daily' },
  ];

  const collectionMap = new Map([
    ['users', users],
    ['analytics_events', analyticsEvents],
    ['session_analytics', analyticsEvents],
    ['user_feature_states', userFeatureStates],
    ['payment_events', paymentEvents],
    ['payment_tickets', paymentTickets],
    ['goals', goals],
    ['habits', habits],
  ]);

  const db = {
    collection(name) {
      return {
        aggregate(pipeline) {
          const rows = collectionMap.get(name) ?? [];
          const groupBy = pipeline.find((stage) => stage.$group && stage.$group._id && stage.$group._id === '$ssId');
          if (name === 'users' && groupBy) return { toArray: async () => users.map((u) => ({ _id: u.ssId })) };
          if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id.m)) return { toArray: async () => rows };
          if (name === 'user_feature_states') {
            return { toArray: async () => rows.map((r) => ({ _id: r.featureKey, count: 1 })) };
          }
          if (name === 'payment_events') {
            return { toArray: async () => rows.filter((r) => r.status === 'active').map((r) => ({ _id: r.planKey, count: 1 })) };
          }
          if (name === 'payment_tickets') {
            return { toArray: async () => rows.map((r) => ({ _id: r.planKey, amountPaid: r.amountPaid })) };
          }
          if (name === 'goals') {
            return { toArray: async () => rows.map((r) => ({ _id: r.status, count: 1 })) };
          }
          if (name === 'habits') {
            return { toArray: async () => rows.map((r) => ({ _id: r.completed ? 'completed' : 'not_completed', count: 1 })) };
          }
          return { toArray: async () => [] };
        },
      };
    },
  };

  const analyse = async (productConfig, name) => {
    const schemaMap = {
      users: [
        { path: 'ssId', type: 'string', sensitive: false },
        { path: 'createdAt', type: 'date', sensitive: false },
      ],
      analytics_events: [
        { path: 'userId', type: 'string', sensitive: false },
        { path: 'timestamp', type: 'date', sensitive: false },
      ],
      session_analytics: [
        { path: 'userId', type: 'string', sensitive: false },
        { path: 'date', type: 'date', sensitive: false },
      ],
      user_feature_states: [
        { path: 'userId', type: 'string', sensitive: false },
        { path: 'featureKey', type: 'string', sensitive: false },
      ],
      payment_events: [
        { path: 'userId', type: 'string', sensitive: false },
        { path: 'status', type: 'string', sensitive: false },
      ],
      payment_tickets: [
        { path: 'userId', type: 'string', sensitive: false },
        { path: 'amountPaid', type: 'number', sensitive: false },
      ],
      goals: [
        { path: 'userId', type: 'string', sensitive: false },
        { path: 'status', type: 'string', sensitive: false },
      ],
      habits: [
        { path: 'userId', type: 'string', sensitive: false },
        { path: 'completed', type: 'boolean', sensitive: false },
      ],
    };
    return {
      name,
      db,
      schema: { fields: schemaMap[name] || [] },
      filter: {},
      prof: {
        count: (collectionMap.get(name) || []).length,
        dateField: name.includes('event') || name === 'session_analytics' ? 'timestamp' : 'createdAt',
        maxDate: new Date('2026-09-30T00:00:00Z'),
      },
    };
  };

  const { productBusiness } = createBusiness({
    collectionsOf: async () => ['users', 'analytics_events', 'session_analytics', 'user_feature_states', 'payment_events', 'payment_tickets', 'goals', 'habits'],
    analyse,
    QUERY_MS: 30000,
    CONCURRENCY: 1,
    isProtected: () => false,
    ruleConditions: () => [],
    RULES: [],
    config: { timezone: 'UTC' },
    DEMO: false,
  });

  const result = await productBusiness(product, []);
  const featureMetric = result.metricCatalog.find((m) => m.id === 'feature-adoption');
  const paidMetric = result.metricCatalog.find((m) => m.id === 'paid-conversion-and-revenue');
  const retentionMetric = result.metricCatalog.find((m) => m.id === 'new-user-retention-by-cohort');

  assert.ok(featureMetric);
  assert.equal(featureMetric.available, true);
  assert.ok(paidMetric);
  assert.equal(paidMetric.available, true);
  assert.ok(retentionMetric);
  assert.ok(retentionMetric.available || retentionMetric.reason.includes('Not available') || retentionMetric.value !== null);
});
