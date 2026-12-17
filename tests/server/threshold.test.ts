import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase, queries } from '../../src/server/database.js';

test('a score displayed as 90.0% can still miss the target', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());

  // An isolated larger cohort makes rounding observable. Exactly an hour is
  // on time, but one extra second counts as late even at minute precision.
  await db.exec(`
    INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
    SELECT 'edge-' || n, TIMESTAMPTZ '2026-03-01 00:00:00Z',
           TIMESTAMPTZ '2026-03-01 01:00:00Z'
             + CASE WHEN n <= 188 THEN interval '0' ELSE interval '1 second' END,
           60, false
    FROM generate_series(1, 209) AS n
  `);
  const periods = await db.transaction((tx) => queries(tx).periods());
  const march = periods.find((row) => row.period === '2026-03');
  assert.ok(march);
  assert.equal(march.onTime, 188);
  assert.equal(march.late, 21);
  assert.equal(march.adjustedPct, 90);
  assert.equal(march.meetsTarget, false);
});
