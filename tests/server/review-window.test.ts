import assert from 'node:assert/strict';
import test from 'node:test';
import { queryReports, writeReview } from '../../src/server/api.js';
import { openDatabase, queries } from '../../src/server/database.js';

test('review eligibility uses the same Riyadh month as the report across year end and leap day', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  await db.exec(`
    SET TIME ZONE 'America/Los_Angeles';
    INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
    SELECT id, stop - interval '1 minute', stop, 1, cancelled FROM (VALUES
      ('dec', timestamptz '2023-12-31 20:59:59.999999Z', true),
      ('jan', timestamptz '2023-12-31 21:00Z', false),
      ('feb', timestamptz '2024-02-29 20:59:59.999999Z', false),
      ('mar', timestamptz '2024-02-29 21:00Z', true),
      ('last', timestamptz '9999-12-31 20:59:59.999999Z', false)
    ) AS cases(id, stop, cancelled)
  `);
  for (const [period, expected] of [
    ['0000-01', 404],
    ['2023-11', 404],
    ['2023-12', 422],
    ['2024-01', 201],
    ['2024-02', 201],
    ['2024-03', 422],
    ['2024-04', 404],
    ['9999-12', 201],
  ] as const) {
    const input = { period, expectedRevision: 0, decision: 'flagged', note: 'Check timing' };
    assert.equal((await writeReview(db, input)).status, expected, period);
    const report = await db.transaction((tx) => queries(tx).report({ period }));
    if (expected === 404) assert.equal(report, null);
    else {
      assert.equal(report?.summary.eligible, expected === 201 ? 1 : 0);
      assert.equal(report?.summary.revision, expected === 201 ? 1 : 0);
      assert.equal(report?.tickets.length, 1);
    }
  }
  const stale = {
    period: '2024-01',
    expectedRevision: 0,
    decision: 'flagged',
    note: 'Check timing',
  };
  await db.exec("UPDATE tickets SET cancelled = true WHERE id = 'jan'");
  assert.equal((await writeReview(db, stale)).status, 409);
  assert.equal((await writeReview(db, { ...stale, expectedRevision: 1 })).status, 422);
  await db.exec("DELETE FROM tickets WHERE id = 'jan'");
  assert.equal((await writeReview(db, stale)).status, 404);
});

test('a year 0001 report retains UTC instants and the saved review in a non-UTC session', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  await db.exec(`
    SET TIME ZONE 'America/New_York';
    INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
    VALUES ('first', '0001-01-01 04:00:00.123456Z', '0001-01-01 05:00:00.123456Z', 60, false);
  `);

  const [{ period }] = await db.transaction((tx) => queries(tx).periods());
  assert.equal(period, '0001-01');
  const report = () =>
    queryReports(db, {
      query: `query Read($period: String!) {
        periods { period revision }
        report(period: $period) {
          summary { period eligible revision }
          tickets { id openedAt closedAt outcome }
          reviews { revision decision note followUp { team task dueOn } }
        }
      }`,
      variables: { period },
    });
  const review = {
    decision: 'flagged',
    note: 'مراجعة وقت الإغلاق',
    followUp: { team: 'reporting', task: 'timestamps', dueOn: '2028-02-29' },
  };
  async function checkReport(revision: number) {
    const response = await report();
    assert.deepEqual(JSON.parse(JSON.stringify(response)), {
      status: 200,
      body: {
        data: {
          periods: [{ period, revision }],
          report: {
            summary: { period, eligible: 1, revision },
            tickets: [
              {
                id: 'first',
                openedAt: '0001-01-01T04:00:00.123456Z',
                closedAt: '0001-01-01T05:00:00.123456Z',
                outcome: 'on_time',
              },
            ],
            reviews: revision ? [{ revision, ...review }] : [],
          },
        },
      },
    });
  }
  await checkReport(0);
  const saved = await writeReview(db, { period, expectedRevision: 0, ...review });
  assert.equal(saved.status, 201);
  await checkReport(1);
});
