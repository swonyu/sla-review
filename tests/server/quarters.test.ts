import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { loadReport } from '../../src/client/api.js';
import { queryReports } from '../../src/server/api.js';
import { openDatabase, queries } from '../../src/server/database.js';
import { quarterSchema } from '../../src/server/quarters.js';

const noScenarios = {
  meetsTarget: null,
  recoveredNeeded: null,
  additionalNeeded: null,
  recoveredPct: null,
  additionalPct: null,
  oneAddedPct: null,
};

test('the client reads ticket-weighted quarters alongside the unchanged monthly report', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', async (path: string, init: RequestInit) => {
    assert.equal(path, '/graphql');
    const { status, body } = await queryReports(db, JSON.parse(String(init.body)));
    return Response.json(body, { status });
  });
  const { report, quarters } = await loadReport('2026-06');
  assert.equal(report.summary.adjustedPct, 92.4);
  assert.equal(report.summary.meetsTarget, true);
  assert.deepEqual(quarters, [
    {
      quarter: '2026-Q2',
      periods: ['2026-04', '2026-05', '2026-06'],
      total: 148,
      onTime: 115,
      late: 13,
      cancelled: 20,
      eligible: 128,
      adjustedPct: 89.8,
      targetPct: 90,
      meetsTarget: false,
      recoveredNeeded: 1,
      additionalNeeded: 2,
      recoveredPct: 90.6,
      additionalPct: 90,
      oneAddedPct: 89.9,
    },
  ]);

  // Removing April changes coverage without changing the eligible denominator.
  await db.exec(
    "DELETE FROM tickets WHERE id IN (SELECT id FROM outcomes WHERE period = '2026-04')",
  );
  const partial = await loadReport('2026-05');
  assert.deepEqual(partial.quarters, [
    {
      ...quarters[0],
      periods: ['2026-05', '2026-06'],
      total: 140,
      cancelled: 12,
      adjustedPct: null,
      targetPct: null,
      ...noScenarios,
    },
  ]);
});

test('coverage, eligibility and common targets gate the exact comparison and scenarios', async (t) => {
  // Vary monthly targets without changing the sample policy or the production summaries.
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE VIEW summaries AS
    SELECT period, eligible + cancelled AS total, timely AS "onTime", eligible - timely AS late,
           cancelled, eligible, target AS "targetPct"
    FROM (VALUES
      ('2025-03', 0, 0, 2, 90), ('2025-01', 0, 0, 1, 90), ('2025-02', 0, 0, 1, 90),
      ('2025-04', 1, 8, 0, 90), ('2025-05', 0, 8, 0, 90), ('2025-06', 0, 0, 1, 95),
      ('2025-07', 1, 1, 0, 100), ('2025-08', 1, 1, 0, 100), ('2025-09', 0, 1, 0, 100),
      ('2025-10', 1, 1, 0, 100), ('2025-11', 1, 1, 0, 100), ('2025-12', 1, 1, 0, 100),
      ('2026-01', 100, 110, 0, 90), ('2026-02', 88, 99, 0, 90), ('2026-03', 0, 0, 1, 90)
    ) AS months(period, timely, eligible, cancelled, target);
    ${quarterSchema}
  `);
  const rows = await db.transaction((tx) => queries(tx).quarters());
  assert.deepEqual(
    rows.map((row) => row.quarter),
    ['2026-Q1', '2025-Q4', '2025-Q3', '2025-Q2', '2025-Q1'],
  );
  const [rounded, perfect, impossible, mixed, empty] = rows;
  assert.equal(rounded.adjustedPct, 90);
  assert.equal(rounded.meetsTarget, false);
  assert.equal(rounded.recoveredNeeded, 1);
  assert.equal(rounded.additionalNeeded, 1);
  assert.equal(perfect.meetsTarget, true);
  assert.equal(perfect.recoveredNeeded, 0);
  assert.equal(perfect.additionalNeeded, 0);
  assert.equal(perfect.recoveredPct, 100);
  assert.equal(perfect.additionalPct, 100);
  assert.equal(perfect.oneAddedPct, 100);
  assert.equal(impossible.recoveredNeeded, 1);
  assert.equal(impossible.recoveredPct, 100);
  assert.equal(impossible.additionalNeeded, null);
  assert.equal(impossible.additionalPct, null);
  assert.equal(impossible.oneAddedPct, 75);
  assert.deepEqual(mixed, { ...mixed, adjustedPct: 6.3, targetPct: null, ...noScenarios });
  assert.deepEqual(empty, { ...empty, adjustedPct: null, targetPct: 90, ...noScenarios });
  assert.deepEqual(empty.periods, ['2025-01', '2025-02', '2025-03']);
});
