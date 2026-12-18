import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDataSource } from '../dataSource/memory.js';
import { suggestMapping } from '../mapping.js';

test('MemoryDataSource vs mingo query behavior', async () => {
  const ds = new MemoryDataSource('test');
  ds.addCollection('users', [
    { _id: 'u1', email: 'test@example.com', createdAt: new Date('2023-01-01') },
    { _id: 'u2', email: 'real@example.com', createdAt: new Date('2023-01-05') }
  ]);

  const col = ds.collection('users');

  // Test basic aggregate
  const result = await col.aggregate([{ $match: { email: { $regex: 'test' } } }]).toArray();
  assert.equal(result.length, 1);
  assert.equal(result[0]._id, 'u1');

  // Test date truncation
  const dateResult = await col.aggregate([
    { $group: { _id: { $dateTrunc: { date: "$createdAt", unit: "month" } }, count: { $sum: 1 } } }
  ]).toArray();

  assert.equal(dateResult.length, 1);
  assert.equal(dateResult[0]._id.toISOString().startsWith('2023-01-01'), true);
  assert.equal(dateResult[0].count, 2);
});

test('suggestMapping works', async () => {
  const ds = new MemoryDataSource('test');
  ds.addCollection('users', [
    { _id: 'u1', email: 'a@b.com', customerId: 'c1' }
  ]);
  ds.addCollection('events', [
    { _id: 'e1', customerId: 'c1', action: 'login' }
  ]);

  const mapping = await suggestMapping(ds);
  assert.equal(mapping.signupCollection, 'users');
  assert.equal(mapping.signupUserField, 'customerId');
  assert.deepEqual(mapping.activityCollections, ['events']);
  assert.equal(mapping.activityUserField, 'customerId');
});
