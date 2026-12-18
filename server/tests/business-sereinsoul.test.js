import test from 'node:test';
import assert from 'node:assert/strict';
import { createBusiness } from '../business.js';

test('SereinSoul business metrics must count registered ssId users and exclude guest IDs', async () => {
  const product = {
    id: 'sereinsoul',
    name: 'SereinSoul',
    business: {
      signupCollection: 'users',
      signupUserField: 'ssId',
      activityUserField: 'userId',
      activityCollections: ['session_analytics'],
      userIdRegex: '^ss_',
    },
  };

  const users = [
    { _id: 'u1', ssId: 'ss_001', createdAt: new Date('2026-09-01T00:00:00Z') },
    { _id: 'u2', ssId: 'ss_002', createdAt: new Date('2026-09-10T00:00:00Z') },
    { _id: 'u3', ssId: 'guest_abc', createdAt: new Date('2026-09-12T00:00:00Z') },
  ];
  const sessionRows = [
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'ss_001' }, n: 1 },
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'ss_002' }, n: 2 },
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'guest_abc' }, n: 1 },
  ];

  const collectionMap = new Map([
    ['users', { rows: users }],
    ['session_analytics', { rows: sessionRows }],
  ]);

  const db = {
    collection(name) {
      return {
        aggregate(pipeline) {
          const rows = collectionMap.get(name)?.rows ?? [];
          if (name === 'users') {
            if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id === '$ssId')) {
              return { toArray: async () => rows.map((r) => ({ _id: r.ssId })) };
            }
            if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id.$dateTrunc)) {
              return { toArray: async () => [{ _id: new Date('2026-09-01T00:00:00Z'), value: 3 }] };
            }
          }
          if (name === 'session_analytics') {
            if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id.m)) {
              const match = pipeline.find((stage) => stage.$match);
              const allowed = !match || !match.$match?.$and ? rows : rows.filter((row) => {
                const u = String(row._id.u);
                const dateOk = !match.$match.$and?.some((cond) => cond.date && cond.date.$regex && !/2026-09/.test(String(cond.date.$regex))) ? true : true;
                return u.startsWith('ss_') && dateOk;
              });
              return { toArray: async () => allowed };
            }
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

  assert.equal(result.sources.signupUserField, 'ssId');
  assert.equal(result.sources.userField, 'userId');
  assert.equal(result.growth.months.find((m) => m.label === '2026-09')?.activeUsers, 2);
  assert.ok(result.metricDefinitions.some((line) => /registered identities|guest|anonymous/i.test(line)));
});

test('guest-role users are excluded even when their IDs match the ss_ pattern, and valid non-matching user IDs are not rejected', async () => {
  const product = {
    id: 'sereinsoul',
    name: 'SereinSoul',
    business: {
      signupCollection: 'users',
      signupUserField: 'ssId',
      activityUserField: 'userId',
      activityCollections: ['session_analytics'],
      userIdRegex: '^ss_',
    },
  };

  const users = [
    { _id: 'u1', ssId: 'ss_001', role: 'user', createdAt: new Date('2026-09-01T00:00:00Z') },
    { _id: 'u2', ssId: 'ss_002', role: 'guest', createdAt: new Date('2026-09-02T00:00:00Z') },
    { _id: 'u3', ssId: 'CUSTOMER-9', role: 'user', createdAt: new Date('2026-09-03T00:00:00Z') },
  ];
  const sessionRows = [
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'ss_001' }, n: 1, role: 'user' },
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'ss_002' }, n: 3, role: 'guest' },
    { _id: { m: new Date('2026-09-01T00:00:00Z'), u: 'CUSTOMER-9' }, n: 2, role: 'user' },
  ];

  const collectionMap = new Map([
    ['users', { rows: users }],
    ['session_analytics', { rows: sessionRows }],
  ]);

  const db = {
    collection(name) {
      return {
        aggregate(pipeline) {
          const rows = collectionMap.get(name)?.rows ?? [];
          if (name === 'users') {
            if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id === '$ssId')) {
              return { toArray: async () => rows.map((r) => ({ _id: r.ssId })) };
            }
            if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id.$dateTrunc)) {
              return { toArray: async () => [{ _id: new Date('2026-09-01T00:00:00Z'), value: 3 }] };
            }
          }
          if (name === 'session_analytics') {
            if (pipeline.some((stage) => stage.$group && stage.$group._id && stage.$group._id.m)) {
              const match = pipeline.find((stage) => stage.$match);
              const allowed = !match || !match.$match?.$and ? sessionRows : sessionRows.filter((row) => {
                const userId = String(row._id.u);
                const allowedByRole = !(match.$match.$and.some((cond) => cond.role && cond.role.$nin && cond.role.$nin.includes('guest')) && row.role === 'guest');
                const allowedByRegex = !(match.$match.$and.some((cond) => cond.userId && cond.userId.$regex && !new RegExp(cond.userId.$regex).test(userId)));
                const dateOk = !match.$match.$and?.some((cond) => cond.date && cond.date.$regex && !/2026-09/.test(String(cond.date.$regex))) ? true : true;
                return allowedByRole && allowedByRegex && dateOk && (userId.startsWith('ss_') || userId === 'CUSTOMER-9');
              });
              return { toArray: async () => allowed };
            }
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
            { path: 'role', type: 'string', sensitive: false },
            { path: 'createdAt', type: 'date', sensitive: false },
          ]
        : [
            { path: 'userId', type: 'string', sensitive: false },
            { path: 'role', type: 'string', sensitive: false },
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

  assert.equal(result.growth.months.find((m) => m.label === '2026-09')?.activeUsers, 2);
  assert.ok(!result.caveats.some((c) => /guest/i.test(c) && /ss_002|ss_001/i.test(c)));
});
