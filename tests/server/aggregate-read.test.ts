import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase, queries, submit } from '../../src/server/database.js';

test('concurrent report fields share one aggregate read and refresh on the next transaction', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  const period = '2026-06';
  await db.transaction(async (tx) => {
    const spy = t.mock.method(tx, 'query');
    const sql = queries(tx);
    const [quarters, periods] = await Promise.all([sql.quarters(), sql.periods()]);
    assert.equal(spy.mock.callCount(), 1);
    const report = await sql.report({ period });
    assert.equal(spy.mock.callCount(), 3); // The remaining reads are tickets and review history.
    assert.deepEqual(report?.summary, periods[0]);
    assert.equal(report?.summary.revision, 0);
    assert.deepEqual(quarters[0].periods, ['2026-04', '2026-05', '2026-06']);
    assert.deepEqual(
      periods.map((m) => m.period),
      ['2026-06', '2026-05', '2026-04'],
    );
  });
  await submit(db, { period, expectedRevision: 0, decision: 'flagged', note: 'Check totals' });
  await db.transaction(async (tx) => {
    const sql = queries(tx);
    const [report, periods] = await Promise.all([sql.report({ period }), sql.periods()]);
    assert.equal(report?.summary.revision, 1);
    assert.equal(report?.reviews[0].revision, 1);
    assert.deepEqual(periods[0], report?.summary);
  });
});

test('the public quarters view retains its original shape for older database clients', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  // PostgreSQL cannot remove appended view columns with CREATE OR REPLACE VIEW.
  const { rows } = await db.query('SELECT * FROM quarters ORDER BY quarter DESC');
  const response = await db.transaction((tx) => queries(tx).quarters());
  assert.deepEqual(rows, response);
  assert.equal(Object.hasOwn(rows[0], 'months'), false);
});
