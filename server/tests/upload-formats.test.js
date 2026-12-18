import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import ExcelJS from 'exceljs';
import { buildDataSource, LIMITS } from '../upload.js';

const buf = (s) => Buffer.from(s, 'utf8');
const rows = (ds, name) => ds.collection(name).aggregate([{ $match: {} }]).toArray();

test('CSV: numbers, booleans, dates are typed; empty cells become null', async () => {
  const { ds, summary } = await buildDataSource('t', buf('\ufeffuserId,amount,paid,at,note\nu1,120.5,true,2026-03-01T10:00:00Z,\n'), 'pay.csv');
  assert.deepEqual(summary.collections, [{ name: 'pay', rows: 1 }]);
  const [r] = await rows(ds, 'pay');
  assert.equal(r.userId, 'u1');
  assert.equal(r.amount, 120.5);
  assert.equal(r.paid, true);
  assert.ok(r.at instanceof Date);
  assert.equal(r.note, null);
  // numeric analytics ($type: number) now work on CSV data
  assert.equal(await ds.collection('pay').countDocuments({ amount: { $type: 'number' } }), 1);
});

test('NDJSON: blank lines/CRLF ok, bad line reports its number, Mongo Extended JSON is revived', async () => {
  const good = '{"_id":{"$oid":"64b7f0c2a1b2c3d4e5f60718"},"at":{"$date":"2026-01-02T03:04:05Z"},"n":{"$numberLong":"42"}}\r\n\r\n{"a":1}\n';
  const { ds } = await buildDataSource('t', buf(good), 'e.ndjson');
  const [first] = await rows(ds, 'e');
  assert.equal(first._id, '64b7f0c2a1b2c3d4e5f60718');
  assert.ok(first.at instanceof Date);
  assert.equal(first.n, 42);
  await assert.rejects(buildDataSource('t', buf('{"a":1}\n{oops}\n'), 'e.ndjson'), /line 2/);
});

test('JSON: array, single object file with several collections, and invalid JSON', async () => {
  const a = await buildDataSource('t', buf('[{"x":1},{"x":2}]'), 'c.json');
  assert.equal(a.summary.collections[0].rows, 2);
  const m = await buildDataSource('t', buf('{"users":[{"id":1}],"events":[{"id":2},{"id":3}]}'), 'dump.json');
  assert.deepEqual(m.summary.collections.map((c) => c.name).sort(), ['dump_events', 'dump_users']);
  await assert.rejects(buildDataSource('t', buf('{nope'), 'b.json'), /not valid JSON/);
  await assert.rejects(buildDataSource('t', buf('[1,2,3]'), 'b.json'), /must be an object/);
});

test('XLSX: every sheet becomes a collection', async () => {
  const wb = new ExcelJS.Workbook();
  const s1 = wb.addWorksheet('payments'); s1.addRow(['userId', 'amount']); s1.addRow(['u1', 10]);
  const s2 = wb.addWorksheet('refunds'); s2.addRow(['userId', 'amount']); s2.addRow(['u1', 5]);
  const { summary } = await buildDataSource('t', Buffer.from(await wb.xlsx.writeBuffer()), 'fin.xlsx');
  assert.deepEqual(summary.collections.map((c) => c.name), ['fin_payments', 'fin_refunds']);
  await assert.rejects(buildDataSource('t', buf('not a workbook'), 'x.xlsx'), /Excel/);
});

test('ZIP: collections extracted, junk/traversal skipped, name collisions kept apart', async () => {
  const zip = new AdmZip();
  zip.addFile('users.csv', buf('id\n1\n'));
  zip.addFile('archive/users.json', buf('[{"id":2}]'));
  zip.addFile('notes.txt', buf('hi'));
  zip.addFile('__MACOSX/x.csv', buf('a\n1'));
  zip.addFile('evil.csv', buf('a\n1'));
  zip.getEntry('evil.csv').entryName = '../evil.csv';   // adm-zip sanitises on add, so set a real traversal name
  const { ds, summary } = await buildDataSource('t', zip.toBuffer(), 'bundle.zip');
  assert.equal(summary.collections.length, 2);
  assert.equal(new Set(summary.collections.map((c) => c.name)).size, 2);
  assert.equal(summary.skipped.length, 3);
  assert.ok(summary.skipped.some((s) => s.file === '../evil.csv' && s.reason === 'ignored'));
  assert.equal((await ds.listCollections().toArray()).length, 2);
});

test('ZIP: bomb and too-many-files are rejected before anything is inflated', async () => {
  const bomb = new AdmZip();
  bomb.addFile('big.json', Buffer.alloc(LIMITS.zipMaxUncompressedBytes + 1, 48));
  await assert.rejects(buildDataSource('t', bomb.toBuffer(), 'b.zip'), /allowed size/);
  const many = new AdmZip();
  for (let i = 0; i <= LIMITS.zipMaxEntries; i++) many.addFile(`f${i}.csv`, buf('a\n1'));
  await assert.rejects(buildDataSource('t', many.toBuffer(), 'm.zip'), /more than/);
});

test('unsupported type is rejected with a clear message', async () => {
  await assert.rejects(buildDataSource('t', buf('x'), 'a.pdf'), /Unsupported file type/);
});
