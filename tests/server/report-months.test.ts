import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase, queries } from '../../src/server/database.js';

test('the month range and totals agree across Riyadh midnight, leap day and year end', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  await db.exec(`
    SET TIME ZONE 'America/Los_Angeles';
    INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
    SELECT id, stop - elapsed, stop, 60, cancelled FROM (VALUES
      ('dec', timestamptz '2023-12-31 20:59:59.999Z', interval '1 hour', false),
      ('jan', timestamptz '2023-12-31 21:00Z', interval '2 hours', true),
      ('b', timestamptz '2024-01-31 21:00Z', interval '1 hour 1 millisecond', false),
      ('a', timestamptz '2024-01-31 21:00Z', interval '1 hour', false),
      ('leap', timestamptz '2024-02-29 20:59:59.999Z', interval '1 minute', true),
      ('mar', timestamptz '2024-02-29 21:00Z', interval '2 hours', false)
    ) AS cases(id, stop, elapsed, cancelled);
  `);
  await db.transaction(async (tx) => {
    const sql = queries(tx);
    const months = await sql.periods();
    assert.deepEqual(
      months.map((m) => [m.period, m.onTime, m.late, m.cancelled]),
      [
        ['2024-03', 0, 1, 0],
        ['2024-02', 1, 1, 1],
        ['2024-01', 0, 0, 1],
        ['2023-12', 1, 0, 0],
      ],
    );
    const ids = [];
    for (const month of months) {
      const report = await sql.report(month);
      assert.deepEqual(report?.summary, month);
      ids.push(report?.tickets.map((ticket) => ticket.id));
    }
    assert.deepEqual(ids, [['mar'], ['a', 'b', 'leap'], ['jan'], ['dec']]);
    assert.equal(await sql.report({ period: '2024-04' }), null);
    const [quarter] = await sql.quarters();
    assert.equal(quarter.total, 5);
    assert.equal(quarter.adjustedPct, 33.3);
  });
});
