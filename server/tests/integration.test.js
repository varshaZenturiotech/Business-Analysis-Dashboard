import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryDataSource } from '../dataSource/memory.js';

// index.js calls db.listCollections({}, { nameOnly: true }).toArray() on every data source,
// so the in-memory source must return a Mongo-style cursor, not a bare array.
test('MemoryDataSource listCollections is Mongo-compatible (cursor with toArray)', async () => {
  const ds = new MemoryDataSource('test');
  ds.addCollection('users', [{ _id: 1 }]);
  const cursor = ds.listCollections({}, { nameOnly: true });
  assert.equal(typeof cursor.toArray, 'function');
  assert.deepEqual(await cursor.toArray(), [{ name: 'users' }]);
});
