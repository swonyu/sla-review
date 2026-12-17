import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { queryReports } from '../src/server/api.js';
import { openDatabase, queries } from '../src/server/database.js';

// Run the same read against the small demo and a longer history.
// Every synthetic month has 1,000 closures, starting at midnight in Riyadh.
const db = await openDatabase();
async function measure(months: number, previous = 0) {
  if (months) {
    await db.exec(`
      WITH history AS (
        SELECT 'H-' || m || '-' || i AS id, i,
          (timestamp '2026-04-01' - m * interval '1 month'
            + (i - 1) * interval '39 minutes') AT TIME ZONE 'Asia/Riyadh' AS stop
        FROM generate_series(${previous + 1}, ${months}) m CROSS JOIN generate_series(1, 1000) i
      )
      INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
      SELECT id, stop - interval '60 minutes' - (i % 17 = 0)::int * interval '1 second',
             stop, 60, i % 13 = 0 FROM history;
    `);
  }
  await db.exec('ANALYZE tickets');
  const read = () =>
    db.transaction(async (tx) => {
      const sql = queries(tx);
      const periods = await sql.periods();
      const quarters = await sql.quarters();
      const report = await sql.report({ period: '2026-06' });
      return { periods, quarters, report };
    });

  const result = await read();
  const tickets = 148 + 1000 * months;
  assert.equal(result.periods.length, 3 + months);
  assert.equal(
    result.quarters.reduce((total, q) => total + q.total, 0),
    tickets,
  );
  assert.equal(result.report?.tickets.length, 100);
  const fingerprint = createHash('sha256').update(JSON.stringify(result)).digest('hex');

  const execute = () =>
    queryReports(db, {
      query: `{
      periods { period onTime eligible adjustedPct meetsTarget revision }
      quarters { quarter periods onTime eligible adjustedPct meetsTarget }
      report(period: "2026-06") {
        summary { period onTime eligible adjustedPct meetsTarget revision }
        tickets { id openedAt closedAt limitMinutes cancelled outcome }
        reviews { revision decision }
      }
    }`,
    });
  const reference = await execute();
  assert.equal(reference.status, 200);
  const times: number[] = [],
    graphTimes: number[] = [];
  for (let i = -2; i < 13; i++) {
    const start = performance.now();
    const next = await read();
    const split = performance.now();
    const response = await execute();
    const end = performance.now();
    assert.deepEqual(next, result);
    assert.deepEqual(response, reference);
    if (i >= 0) {
      times.push(split - start);
      graphTimes.push(end - split);
    }
  }
  const median = (values: number[]) =>
    Number([...values].sort((a, b) => a - b)[Math.floor(values.length / 2)].toFixed(2));
  const { rows } = await db.query<{ bytes: number }>(
    "SELECT coalesce(pg_relation_size(to_regclass('tickets_closed_at')), 0)::int AS bytes",
  );
  console.log(
    JSON.stringify({
      tickets,
      transactionMedianMs: median(times),
      graphQLMedianMs: median(graphTimes),
      indexBytes: rows[0].bytes,
      fingerprint,
      graphQLFingerprint: createHash('sha256').update(JSON.stringify(reference)).digest('hex'),
      ...(process.argv.includes('samples') ? { times, graphTimes } : {}),
    }),
  );
  if (process.argv.includes('plans')) {
    const { rows: views } = await db.query<{ grouped: boolean }>(
      "SELECT to_regclass('quarter_totals') IS NOT NULL AS grouped",
    );
    const view = views[0].grouped ? 'quarter_totals' : 'quarters';
    const plan = await db.query<{ 'QUERY PLAN': string }>(
      `EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM ${view} ORDER BY quarter DESC`,
    );
    console.log(plan.rows.map((row) => row['QUERY PLAN']).join('\n'));
  }
}

try {
  await measure(0);
  await measure(60);
  await measure(120, 60);
} finally {
  await db.close();
}
