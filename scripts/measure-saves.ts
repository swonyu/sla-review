import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { queryReports, writeReview } from '../src/server/api.js';
import { openDatabase } from '../src/server/database.js';

const cases = [
  { period: '2026-06', total: 100, eligible: 92, status: 201 },
  { period: '2026-07', total: 90000, eligible: 81000, status: 201 },
  { period: '2026-08', total: 11000, eligible: 0, status: 422 },
  { period: '2026-09', total: 0, eligible: 0, status: 404 },
];
const warmups = 4;
const samples = 16;

function describe(times: number[]) {
  assert(times.every((ms) => Number.isFinite(ms) && ms > 0));
  const sorted = times.toSorted((a, b) => a - b);
  const middle = sorted.length / 2;
  const median = (sorted[middle - 1] + sorted[middle]) / 2;
  const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
  return { n: times.length, medianMs: +median.toFixed(3), p95Ms: +p95.toFixed(3) };
}

async function measure(
  db: Awaited<ReturnType<typeof openDatabase>>,
  scenario: (typeof cases)[number],
) {
  const { period, total, eligible, status } = scenario;
  const times: number[] = [];
  const responses = [];
  const reviews = [];
  // Keep all writes, including warmups, within the report's 20-review window.
  for (let i = 0; i < warmups + samples; i++) {
    const review = {
      decision: 'flagged',
      note: `Check closure timestamps, pass ${i + 1}`,
      followUp: { team: 'operations', task: 'timestamps', dueOn: '2027-01-15' },
    };
    const input = { period, expectedRevision: reviews.length, ...review };
    const start = performance.now();
    const result = await writeReview(db, input);
    const elapsed = performance.now() - start;
    if (i >= warmups) times.push(+elapsed.toFixed(6));
    assert.equal(result.status, status, period);
    if (status === 201) {
      assert('createdAt' in result.body && Number.isFinite(Date.parse(result.body.createdAt)));
      const { createdAt, ...saved } = result.body;
      const expected = { revision: i + 1, ...review };
      assert.deepEqual(saved, expected);
      reviews.unshift(expected);
    }
    responses.push(result);
  }

  // An unknown period has no report, so verify its empty history directly too.
  const { rows } = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM reviews WHERE period = $1',
    [period],
  );
  assert.equal(rows[0].n, reviews.length);
  const report = await queryReports(db, {
    query: `query Check($period: String!) {
      report(period: $period) {
        summary { period total eligible revision }
        reviews { revision decision note followUp { team task dueOn } }
      }
    }`,
    variables: { period },
  });
  const summary = { period, total, eligible, revision: reviews.length };
  assert.deepEqual(JSON.parse(JSON.stringify(report)), {
    status: 200,
    body: { data: { report: total ? { summary, reviews } : null } },
  });
  const stable = JSON.stringify({ responses, report }, (key, value) =>
    key === 'createdAt' ? undefined : value,
  );
  const fingerprint = createHash('sha256').update(stable).digest('hex');
  return { ...scenario, ...describe(times), fingerprint, times };
}

async function run(build: string) {
  const db = await openDatabase();
  try {
    await db.exec(`
      WITH closures AS (
        SELECT 'july-' || i AS id, i,
          timestamptz '2026-07-01 00:00+03' + (i - 1) * interval '29 seconds' AS stop,
          i % 10 = 0 AS cancelled
        FROM generate_series(1, 90000) i
        UNION ALL
        SELECT 'aug-' || i, i,
          timestamptz '2026-08-01 00:00+03' + (i - 1) * interval '4 minutes', true
        FROM generate_series(1, 11000) i
      )
      INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
      SELECT id, stop - (CASE WHEN i % 11 = 0 THEN 75 ELSE 10 + i % 51 END) * interval '1 minute',
             stop, 60, cancelled FROM closures;
      ANALYZE tickets;
    `);
    for (const scenario of cases) {
      console.log(JSON.stringify({ build, ...(await measure(db, scenario)) }));
    }
  } finally {
    await db.close();
  }
}

function compare(path: string) {
  type Run = Awaited<ReturnType<typeof measure>> & { build: string };
  const runs: Run[] = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const results = [];
  const builds = ['b1c26a9', 'current'];
  const repetitions = 6;
  assert.equal(runs.length, cases.length * builds.length * repetitions);
  for (const scenario of cases) {
    const rows = runs.filter((row) => row.period === scenario.period);
    assert.match(rows[0].fingerprint, /^[a-f0-9]{64}$/);
    for (const { build, fingerprint, times, ...stats } of rows) {
      assert(builds.includes(build));
      assert.equal(fingerprint, rows[0].fingerprint, scenario.period);
      assert.equal(times.length, samples);
      assert.deepEqual(stats, { ...scenario, ...describe(times) });
    }
    for (const build of builds) {
      const group = rows.filter((row) => row.build === build);
      assert.equal(group.length, repetitions);
      results.push({ ...scenario, build, ...describe(group.flatMap((row) => row.times)) });
    }
  }
  console.table(results);
}

const [mode = 'current', path = 'docs/review-write-samples.jsonl'] = process.argv.slice(2);
if (mode === 'compare') compare(path);
else {
  assert(mode === 'current' || mode === 'b1c26a9');
  await run(mode);
}
