import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilter, parseExclude, ruleConditions } from '../index.js';

test('exclusion rules stay consistent across related collections and unsupported filters are explained', async () => {
  const product = {
    id: 'demo',
    name: 'Demo',
    business: {
      signupCollection: 'users',
      signupUserField: 'ssId',
      activityUserField: 'userId',
      activityCollections: ['session_analytics'],
      userIdRegex: '^ss_',
    },
  };

  const db = {
    collection(name) {
      const users = [{ ssId: 'ss_001' }, { ssId: 'test-user-1' }, { ssId: 'ss_002' }];
      const orgs = [{ orgId: 'ORG-006' }, { orgId: 'ORG-001' }];
      return {
        findOne: async () => ({ userId: 'ss_001', orgId: 'ORG-001' }),
        aggregate: () => ({
          toArray: async () => name === 'users' ? users.map((u) => ({ _id: u.ssId })) : orgs.map((o) => ({ _id: o.orgId })),
        }),
      };
    },
    listCollections: () => ({
      toArray: async () => [{ name: 'users' }, { name: 'session_analytics' }, { name: 'organizations' }],
    }),
  };

  const rules = [
    { id: 'internal-users', fields: ['email', 'userEmail'], type: 'regex', pattern: 'zenturiotech|sereinsoul', default: true },
    { id: 'internal-orgs', fields: ['orgId', 'organizationId'], type: 'in', values: ['ORG-006'], default: false },
  ];

  const filter = await buildFilter(product, ['internal-users', 'internal-orgs'], new Set(['orgId', 'userId', 'email']), 'session_analytics', db);
  assert.ok(filter.$and);
  assert.ok(filter.$and.some((part) => part.userId && part.userId.$nin));
  assert.ok(filter.$and.some((part) => part.orgId && part.orgId.$nin));

  const fieldSet = new Set(['orgId', 'organizationId', 'userId']);
  assert.equal(ruleConditions(rules[0], fieldSet).length, 0);
  assert.deepEqual(parseExclude('internal-users,unknown-id'), ['internal-users']);
});
