import assert from 'node:assert/strict';
import type { Client } from 'pg';
import { Interrupted } from '../../../scripts/interrupt.js';
import { checkProposal } from '../../../src/server/proposal.js';
import { queryReports, writeReview } from '../../../src/server/api.js';
import { openDatabase, sample, schema, type Store } from '../../../src/server/database.js';
import { quarterSchema } from '../../../src/server/quarters.js';
import type { FollowUp, Review } from '../../../src/shared/contract.js';
import { store } from '../src/store.js';
import { withServer } from '../src/temporary.js';
import { checkExport } from './snapshot.js';

const snapshot = 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';
const june = '2026-06';
const may = '2026-05';

async function embeddedSample() {
  const embedded = await openDatabase();
  const checks = [];
  try {
    for (const period of ['2026-04', may, june]) {
      const input = {
        query: `query Sample($period: String!) {
          quarters { quarter periods eligible onTime meetsTarget recoveredNeeded additionalNeeded }
          report(period: $period) {
            summary { period total eligible onTime late cancelled adjustedPct meetsTarget revision }
            tickets { id openedAt closedAt limitMinutes elapsedMinutes cancelled outcome }
          }
        }`,
        variables: { period },
      };
      const expected = await queryReports(embedded, input);
      assert.equal(expected.status, 200);
      assert.ok('data' in expected.body && expected.body.data?.report);
      checks.push({ input, expected });
    }
    return checks;
  } finally {
    await embedded.close();
  }
}

type Entry = Omit<Review, 'createdAt'>;

async function checkReport(db: Store, period: string, revision: number, reviews: Entry[]) {
  const response = await queryReports(db, {
    query: `query History($period: String!) {
      report(period: $period) {
        summary { revision }
        reviews { revision decision note followUp { team task dueOn } }
      }
    }`,
    variables: { period },
  });
  // GraphQL creates objects without prototypes. Compare their public fields.
  assert.deepEqual(structuredClone(response), {
    status: 200,
    body: { data: { report: { summary: { revision }, reviews } } },
  });
}

async function interleaveReads(reader: Client, writer: Client) {
  let history: Entry[] = [];
  for (const [begin, isolation] of [
    ['BEGIN READ ONLY', 'read committed'],
    [snapshot, 'repeatable read'],
  ] as const) {
    const previous = history.length;
    const revision = previous + 1;
    const review = {
      decision: 'flagged',
      note: `Check June deadlines, pass ${revision}.`,
    } as const;
    const updated = [{ ...review, revision, followUp: null }, ...history];
    const db = store(reader, begin, async (sql) => {
      if (!sql.includes('quarter_totals')) return;
      const { rows } = await reader.query(`
        SELECT current_setting('transaction_isolation') AS isolation,
               current_setting('transaction_read_only') AS readonly
      `);
      assert.deepEqual(rows, [{ isolation, readonly: 'on' }]);
      const saved = await writeReview(store(writer), {
        period: june,
        expectedRevision: previous,
        ...review,
      });
      assert.equal(saved.status, 201);
    });

    // The write commits after the aggregate query and before the history query.
    const visible = isolation === 'read committed' ? updated : history;
    await checkReport(db, june, previous, visible);
    await checkReport(store(reader, snapshot), june, revision, updated);
    console.log(
      `${isolation}: summary ${previous}, newest review ${visible[0].revision}, refreshed ${revision}.`,
    );
    history = updated;
  }
  return history;
}

async function overlapAssignment(first: Client, second: Client, history: Entry[]) {
  const expectedRevision = history[0].revision;
  const input = { period: june, expectedRevision, decision: 'flagged', note: 'Check June totals.' };
  const winner = {
    decision: 'flagged',
    note: 'Check June timestamps.',
    followUp: { team: 'quality', task: 'timestamps', dueOn: '2026-07-01' },
  } as const;
  const paused = store(first, 'BEGIN', async (sql) => {
    // Commit an assignment after eligibility was read, before loading the latest review.
    if (!sql.includes('END AS eligible') || sql.includes('INSERT')) return;
    const saved = await writeReview(store(second), { period: june, expectedRevision, ...winner });
    assert.equal(saved.status, 201);
  });
  const overlapping = await writeReview(paused, input);
  const replay = await writeReview(store(first), input);
  assert.equal(replay.status, 409);
  assert.deepEqual(overlapping, replay);

  const revision = expectedRevision + 1;
  const current = await writeReview(store(first), { ...input, expectedRevision: revision });
  assert.equal(current.status, 422);
  await checkReport(store(first, snapshot), june, revision, [{ ...winner, revision }, ...history]);
  console.log(
    'June assignment: stale save and replay returned 409, current save without a follow-up returned 422.',
  );
}

function candidate(index: number) {
  const teams: FollowUp['team'][] = ['reporting', 'operations', 'quality'];
  return {
    decision: 'flagged',
    note: `Check May deadlines, reviewer ${index + 1}.`,
    followUp: {
      team: teams[index % teams.length],
      task: 'deadlines',
      dueOn: `2026-06-0${index + 1}`,
    },
  } as const;
}

async function checkRollback(writer: Client, observer: Client) {
  // Fail only the assignment insert, after the handler has inserted the review.
  await writer.query(
    "ALTER TABLE review_followups ADD CONSTRAINT fail_assignment CHECK (period <> '2026-05')",
  );
  try {
    await assert.rejects(
      writeReview(store(writer), { period: may, expectedRevision: 0, ...candidate(0) }),
      { code: '23514', constraint: 'fail_assignment' },
    );
  } finally {
    await writer.query('ALTER TABLE review_followups DROP CONSTRAINT fail_assignment');
  }
  await checkReport(store(observer, snapshot), may, 0, []);
  console.log('Assignment rejected: no May review persisted. Revision 1 is still available.');
}

async function raceWriters(clients: Client[]) {
  const ready = new Set<Client>();
  const gate = Promise.withResolvers<void>();
  const attempts = await Promise.allSettled(
    clients.map(async (client, index) => {
      const db = store(client, 'BEGIN', async (sql) => {
        if (!sql.includes('FROM reviews LEFT JOIN')) return;
        // Wait for every handler to read the same revision and its latest assignment.
        ready.add(client);
        if (ready.size === clients.length) gate.resolve();
        await gate.promise;
      });
      const review = candidate(index);
      try {
        const result = await writeReview(db, { period: may, expectedRevision: 0, ...review });
        return { review, result };
      } finally {
        gate.resolve(); // Release other clients if a handler failed before reaching the gate.
      }
    }),
  );
  const outcomes = attempts.map((attempt) => {
    if (attempt.status === 'rejected') throw attempt.reason;
    return attempt.value;
  });
  assert.equal(ready.size, clients.length);
  const winners = outcomes.filter(({ result }) => result.status === 201);
  assert.equal(winners.length, 1);
  assert.equal(outcomes.filter(({ result }) => result.status === 409).length, clients.length - 1);
  const [{ review, result }] = winners;
  assert.ok('createdAt' in result.body);
  const { createdAt, ...saved } = result.body;
  assert.equal(new Date(createdAt).toISOString(), createdAt);
  assert.deepEqual(saved, { ...review, revision: 1 });
  await checkReport(store(clients[0], snapshot), may, 1, [saved]);
  console.log(
    'Eight writers: one 201, seven 409s. The saved note and assignment match the winner.',
  );
}

try {
  const checks = await embeddedSample();
  await withServer(8, async (clients, signal) => {
    const [reader, writer] = clients;
    await reader.query(schema);
    await reader.query(quarterSchema);
    await reader.query(sample);
    const native = store(reader, snapshot);
    for (const { input, expected } of checks) {
      assert.deepEqual(await queryReports(native, input), expected);
    }
    console.log('April to June: selected GraphQL fields match PGlite.');
    // Pin the business verdict, not only the number of affected tickets.
    const policy = {
      targetPct: 90,
      limitMinutes: 55,
      countCancelled: false,
      effectiveOn: '2026-06-16',
    };
    assert.deepEqual(await checkProposal(native, { period: june, policy }), {
      status: 200,
      body: {
        period: june,
        policy,
        total: 100,
        originalEligible: 92,
        originalOnTime: 85,
        eligible: 92,
        onTime: 83,
        affected: 45,
        preserved: 47,
        changedIds: ['T-2606-092', 'T-2606-098'],
        rate: 90.2,
        meetsTarget: true,
      },
    });
    console.log(
      'June change read-only in PostgreSQL. 45 under the new limit, 47 unchanged, 83 of 92 on time.',
    );
    signal.throwIfAborted();
    const history = await interleaveReads(reader, writer);
    await overlapAssignment(reader, writer, history);
    await checkRollback(writer, reader);
    signal.throwIfAborted();
    await raceWriters(clients);
    signal.throwIfAborted();
    await checkExport(reader, writer, signal);
  });
} catch (error) {
  if (!(error instanceof Interrupted)) throw error;
  process.exitCode = error.exitCode;
  console.error(error.message);
}
