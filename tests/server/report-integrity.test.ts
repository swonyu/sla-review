import assert from 'node:assert/strict';
import test from 'node:test';
import { verify } from '../../scripts/audit.mjs';
import { evidenceFor } from '../../src/client/evidence.js';
import { evaluatePolicy } from '../../src/shared/policy.js';
import { loadReport } from '../../src/client/api.js';
import { queryReports } from '../../src/server/api.js';
import { openDatabase } from '../../src/server/database.js';
import { quarterSchema } from '../../src/server/quarters.js';

type Investigation = Awaited<ReturnType<typeof loadReport>>;

test('the client rejects inconsistent GraphQL rows even if their counts and types look right', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  let change: (data: Investigation) => void = () => {};
  t.mock.method(globalThis, 'fetch', async (_path: string, init: RequestInit) => {
    const { body, status } = await queryReports(db, JSON.parse(String(init.body)));
    assert.equal(status, 200);
    const { data } = body as { data: Investigation };
    change(data);
    return Response.json(body);
  });

  const cases: Record<string, typeof change> = {
    'outside Riyadh window': ({ report }) => {
      const row = report.tickets[0];
      row.openedAt = '2026-05-31T19:59:59.999Z';
      row.closedAt = '2026-05-31T20:59:59.999Z';
    },
    'one millisecond of excess duration': ({ report }) => {
      report.tickets[0].elapsedMinutes += 1 / 60000;
    },
    'reported elapsed time would miss the deadline': ({ report }) => {
      report.tickets[0].elapsedMinutes = 60.000001;
    },
    'duplicate ID': ({ report }) => {
      report.tickets[0].id = report.tickets[1].id;
    },
    'wrong ticket outcome': ({ report }) => {
      report.tickets[0].outcome = 'late';
    },
    'wrong cancellation flag': ({ report }) => {
      report.tickets[0].cancelled = true;
    },
    'wrong time order': ({ report }) => {
      report.tickets.reverse();
    },
    'zero limit': ({ report }) => {
      report.tickets[0].limitMinutes = 0;
    },
    'incorrect rates on both summaries': ({ periods, report }) => {
      periods[0].adjustedPct = report.summary.adjustedPct = 91;
    },
    'nonpositive target on both summaries': ({ periods, report }) => {
      periods[0].targetPct = report.summary.targetPct = 0;
    },
    'wrong monthly verdict': ({ periods }) => {
      periods[1].meetsTarget = true;
    },
    'duplicate month': ({ periods }) => {
      periods.push(periods[0]);
    },
    'quarter sum mismatch': ({ quarters }) => {
      quarters[0].cancelled++;
    },
    'impossible projected verdict': ({ quarters }) => {
      quarters[0].meetsTarget = true;
    },
    'sufficient but nonminimal scenario': ({ quarters }) => {
      quarters[0].additionalNeeded = 3;
      quarters[0].additionalPct = 90.1;
    },
    'inconsistent revision': ({ periods }) => {
      periods[0].revision++;
    },
  };
  for (const [reason, alter] of Object.entries(cases)) {
    change = alter;
    await assert.rejects(loadReport('2026-06'), /Report unavailable/, reason);
  }
  change = () => {};
  assert.equal((await loadReport('2026-06')).report.tickets.length, 100);
});

test('the client accepts partial, mixed-target, ineligible and 100% SQL quarters', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', async (_path: string, init: RequestInit) => {
    const { body, status } = await queryReports(db, JSON.parse(String(init.body)));
    return Response.json(body, { status });
  });
  // Exercise the real SQL view with a different target policy in this database only.
  await db.exec(`
    ALTER VIEW summaries RENAME TO fixed_target;
    CREATE VIEW summaries AS
    SELECT period, total, "onTime", late, cancelled, eligible, target AS "targetPct",
           "reportedPct", "adjustedPct", "onTime" * 100 >= target * nullif(eligible, 0) AS "meetsTarget", revision
    FROM fixed_target CROSS JOIN LATERAL (
      SELECT CASE WHEN period = '2025-04' THEN 95 WHEN period >= '2025-07' THEN 100 ELSE 90 END AS target
    ) AS policy;
    ${quarterSchema}
    INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
    SELECT 'example-' || n, month, month + interval '60 minutes'
      + CASE WHEN n = 9 THEN interval '1 millisecond' ELSE interval '0' END,
      60, n <= 3
    FROM generate_series(1, 12) AS n
    CROSS JOIN LATERAL (SELECT make_date(2025, n, 1) AS month) starts;
    INSERT INTO tickets VALUES
      ('تذكرة', '0001-01-01 04:00:00.123455Z', '0001-01-01 05:00:00.123456Z', 1500, false);
  `);
  const { report, quarters } = await loadReport('0001-01');
  assert.equal(report.tickets[0].id, 'تذكرة');
  assert.deepEqual(
    quarters.map((q) => [q.adjustedPct, q.targetPct, q.additionalNeeded]),
    [
      [100, 100, 0],
      [66.7, 100, null],
      [100, null, null],
      [null, 90, null],
      [null, null, null],
    ],
  );
  assert.equal((await loadReport('2025-09')).report.tickets[0].outcome, 'late');
});

test('one extra microsecond survives SQL, GraphQL, the policy simulator and a fresh export', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  await db.exec(`
    INSERT INTO tickets VALUES
      ('T-2405-002', '2024-05-01 00:00:00.123456Z', '2024-05-01 01:00:00.123457Z', 60, false),
      ('T-2405-001', '2024-05-01 00:00:00.123456Z', '2024-05-01 01:00:00.123456Z', 60, false)`);
  let change = (_data: Investigation) => {};
  t.mock.method(globalThis, 'fetch', async (_path: string, init: RequestInit) => {
    const { body, status } = await queryReports(db, JSON.parse(String(init.body)));
    change((body as { data: Investigation }).data);
    return Response.json(body, { status });
  });

  const { report } = await loadReport('2024-05');
  const [first, second] = report.tickets;
  assert.equal(first.outcome, 'on_time');
  assert.equal(second.outcome, 'late');
  assert.equal(second.closedAt, '2024-05-01T01:00:00.123457Z');
  const policy = { targetPct: 90, limitMinutes: null, countCancelled: false };
  const simulation = evaluatePolicy(report.tickets, policy);
  assert.equal(simulation.minimumLimitMinutes, 61);
  assert.equal(simulation.nearest[0].overrunMs, 0.001);
  assert.deepEqual(simulation.changes, []);
  assert.equal(verify(evidenceFor(report)).onTime, 1);

  // A truncated response must still fail closed, as must a submillisecond reorder.
  change = ({ report }) => {
    report.tickets[1].closedAt = '2024-05-01T01:00:00.123Z';
  };
  await assert.rejects(loadReport('2024-05'), /Report unavailable/);
  change = ({ report }) => {
    report.tickets.reverse();
  };
  await assert.rejects(loadReport('2024-05'), /Report unavailable/);
  change = ({ report }) => {
    report.tickets[1].elapsedMinutes = 60;
  };
  await assert.rejects(loadReport('2024-05'), /Report unavailable/);
});

test('the client checks ID order only when tickets close at the same microsecond', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  // UTF-8 puts the private-use character before the emoji. UTF-16 compares them in reverse.
  const tiedIds = ['T', 'T\uE000', 'T😀'];
  await db.query(
    `INSERT INTO tickets
     SELECT id, '2026-05-02T00:00:00Z', '2026-05-02T01:00:00.123456Z', 120, false
     FROM unnest($1::text[]) AS id`,
    [tiedIds.toReversed()],
  );
  await db.exec(`INSERT INTO tickets VALUES
    ('A', '2026-05-02T00:00:00Z', '2026-05-02T01:00:00.123457Z', 120, false)`);
  let swapTiedRows = false;
  t.mock.method(globalThis, 'fetch', async (_path: string, init: RequestInit) => {
    const { body, status } = await queryReports(db, JSON.parse(String(init.body)));
    if (swapTiedRows) {
      const { tickets } = (body as { data: Investigation }).data.report;
      [tickets[1], tickets[2]] = [tickets[2], tickets[1]];
    }
    return Response.json(body, { status });
  });

  const { report } = await loadReport('2026-05');
  assert.deepEqual(
    report.tickets.map((ticket) => ticket.id),
    [...tiedIds, 'A'],
  );
  swapTiedRows = true;
  await assert.rejects(loadReport('2026-05'), /Report unavailable/);
});
