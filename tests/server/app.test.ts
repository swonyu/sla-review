import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { createApp } from '../../src/server/app.js';
import type { FollowUp, Report, Review, Summary, Submission } from '../../src/shared/contract.js';

const summaryFields = `
  period total onTime late cancelled eligible targetPct reportedPct adjustedPct meetsTarget revision
`;
const query = `query Read($period: String!) {
  periods { ${summaryFields} }
  report(period: $period) {
    summary { ${summaryFields} }
    tickets { id openedAt closedAt limitMinutes elapsedMinutes cancelled outcome }
    reviews { revision decision note createdAt }
  }
}`;

const submission: Submission = {
  period: '2026-06',
  expectedRevision: 0,
  decision: 'flagged',
  note: 'Check exclusions.',
};

const assignment: FollowUp = { team: 'reporting', task: 'exclusions', dueOn: '2028-02-29' };

async function start(t: TestContext, dataDir?: string) {
  const app = await createApp({ dataDir });
  t.after(app.close);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const address = app.server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;

  function post(path: string, body: unknown, headers: Record<string, string> = {}) {
    return fetch(url + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: url, ...headers },
      body: JSON.stringify(body),
    });
  }

  async function read(period: string) {
    const response = await post('/graphql', { query, variables: { period } });
    assert.equal(response.status, 200);
    const result = (await response.json()) as {
      data: { report: Report | null; periods: Summary[] };
    };
    return result.data;
  }

  return { url, read, post, save: (body: unknown) => post('/api/reviews', body) };
}

test('Riyadh closure month, inclusive limit and cancellation exclusions reconcile to the headline', async (t) => {
  const { read } = await start(t);
  const { report, periods } = await read('2026-06');
  assert.ok(report);
  assert.deepEqual(
    periods.map(({ period }) => period),
    ['2026-06', '2026-05', '2026-04'],
  );
  assert.deepEqual(periods[0], report.summary);
  assert.deepEqual(report.summary, {
    period: '2026-06',
    total: 100,
    onTime: 85,
    late: 7,
    cancelled: 8,
    eligible: 92,
    targetPct: 90,
    reportedPct: 85,
    adjustedPct: 92.4,
    meetsTarget: true,
    revision: 0,
  });
  assert.equal(report.tickets[0].closedAt, '2026-05-31T21:00:00.000Z');
  assert.equal(report.tickets[0].elapsedMinutes, 60);
  assert.equal(report.tickets[0].outcome, 'on_time');
  assert.equal(new Set(report.tickets.map((ticket) => ticket.id)).size, 100);
  assert.ok(report.tickets.some((ticket) => ticket.cancelled && ticket.elapsedMinutes < 60));
  assert.ok(report.tickets.some((ticket) => ticket.cancelled && ticket.elapsedMinutes > 60));

  for (const ticket of report.tickets) {
    const elapsed = (Date.parse(ticket.closedAt) - Date.parse(ticket.openedAt)) / 60000;
    assert.equal(ticket.elapsedMinutes, elapsed);
    assert.equal(
      ticket.outcome,
      ticket.cancelled ? 'cancelled' : elapsed <= ticket.limitMinutes ? 'on_time' : 'late',
    );
  }

  assert.equal(periods[1].adjustedPct, 83.3);
  assert.equal(periods[1].meetsTarget, false);
  assert.equal(periods[2].eligible, 0);
  assert.equal(periods[2].adjustedPct, null);
  assert.equal(periods[2].reportedPct, null);
  assert.equal(periods[2].meetsTarget, null);
  assert.equal((await read('2026-03')).report, null);
});

test('two simultaneous submissions for one revision yield one decision and one conflict', async (t) => {
  const { save, read } = await start(t);
  const original = await read(submission.period);
  const responses = await Promise.all([
    save(submission),
    save({ ...submission, decision: 'acknowledged', note: 'تمت المراجعة' }),
  ]);
  const [saved, stale] = responses.sort((a, b) => a.status - b.status);
  assert.equal(saved.status, 201);
  assert.equal(stale.status, 409);
  const receipt = await saved.json();
  const { report, periods } = await read(submission.period);
  assert.ok(report);
  assert.deepEqual(report.reviews, [receipt]);
  assert.equal(report.reviews[0].revision, 1);
  assert.equal(new Date(report.reviews[0].createdAt).toISOString(), report.reviews[0].createdAt);
  assert.equal(report.summary.revision, 1);
  assert.equal(periods[0].revision, 1);
  assert.equal(periods[1].revision, 0);
  assert.deepEqual(report.tickets, original.report?.tickets);
  assert.equal((await save(submission)).status, 409);
});

test('assignments require exact codes, a real calendar day and the matching decision', async (t) => {
  const { save } = await start(t);
  const invalidDates = [
    '0000-01-01',
    '1900-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-01-00',
    '2026-1-01',
    '2026-01-01 ',
    ' 2026-01-01',
    '2026-01-01T00:00:00Z',
    '10000-01-01',
  ];
  for (const followUp of [
    null,
    [],
    'complete',
    { team: 'reporting' },
    { ...assignment, extra: true },
    { ...assignment, team: 'other' },
    { ...assignment, task: 'other' },
    ...invalidDates.map((dueOn) => ({ ...assignment, dueOn })),
  ]) {
    assert.equal((await save({ ...submission, followUp })).status, 400);
  }
  const request = { ...submission, followUp: assignment };
  assert.equal((await save({ ...request, decision: 'acknowledged' })).status, 400);
  assert.equal((await save({ ...request, extra: true })).status, 400);
  assert.equal((await save({ ...request, period: '2026-04' })).status, 422);
  assert.equal((await save(request)).status, 201);
});

test('only the winning assignment can be revised or explicitly completed', async (t) => {
  const { save, read, post } = await start(t);
  const original = await read(submission.period);
  const complete = {
    ...submission,
    decision: 'acknowledged',
    followUp: 'complete',
    note: 'تأكدنا من وقت الإغلاق',
  };
  assert.equal((await save(complete)).status, 422);

  const revised: FollowUp = { team: 'quality', task: 'timestamps', dueOn: '2000-02-29' };
  const attempts = [assignment, { team: 'operations', task: 'deadlines', dueOn: '2026-06-09' }];
  const responses = await Promise.all(
    attempts.map((followUp) => save({ ...submission, followUp })),
  );
  assert.deepEqual(responses.map((item) => item.status).sort(), [201, 409]);
  const winner = responses.findIndex((item) => item.status === 201);
  const first = (await responses[winner].json()) as Review;
  assert.equal(first.revision, 1);
  assert.deepEqual(first.followUp, attempts[winner]);
  assert.equal((await save({ ...submission, period: '2026-05' })).status, 201);
  assert.equal((await save({ ...complete, period: '2026-05', expectedRevision: 1 })).status, 422);
  assert.equal((await save(submission)).status, 409);
  for (const decision of ['acknowledged', 'flagged']) {
    assert.equal((await save({ ...submission, decision, expectedRevision: 1 })).status, 422);
  }
  const changed = await save({ ...submission, expectedRevision: 1, followUp: revised });
  assert.equal(changed.status, 201);
  assert.equal((await save({ ...complete, expectedRevision: 1 })).status, 409);
  const done = await save({ ...complete, expectedRevision: 2 });
  assert.equal(done.status, 201);
  const receipt = (await done.json()) as Review;
  assert.equal(receipt.note, complete.note);
  assert.equal(receipt.decision, 'acknowledged');
  assert.deepEqual(receipt.followUp, revised);
  assert.equal(
    (await save({ ...submission, expectedRevision: 2, followUp: assignment })).status,
    409,
  );
  assert.equal((await save({ ...complete, expectedRevision: 2 })).status, 409);
  assert.equal((await save({ ...complete, expectedRevision: 3 })).status, 422);

  const response = await post('/graphql', {
    query:
      '{ report(period: "2026-06") { reviews { revision decision note createdAt followUp { team task dueOn } } } }',
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    data: { report: { reviews: [receipt, await changed.json(), first] } },
  });
  assert.deepEqual((await read(submission.period)).report?.tickets, original.report?.tickets);
  assert.equal(
    (await save({ ...submission, expectedRevision: 3, followUp: assignment })).status,
    201,
  );
});

test('only eligible periods accept a strict submission and a trimmed 3 to 500 code point note', async (t) => {
  const { save, read } = await start(t);
  for (const change of [
    { period: '2026-13' },
    { period: '2026-6' },
    { expectedRevision: -1 },
    { expectedRevision: 1.5 },
    { expectedRevision: '0' },
    { expectedRevision: 2 ** 31 },
    { decision: 'approve' },
    { extra: false },
    { note: 123 },
    { note: '   ' },
    { note: ' 😀😀 ' },
    { note: '😀'.repeat(501) },
    { note: 'abc\u0000' },
    { note: 'bad\ud800' },
  ]) {
    const response = await save({ ...submission, ...change });
    assert.equal(response.status, 400);
    assert.equal(typeof ((await response.json()) as { error: unknown }).error, 'string');
  }
  assert.equal((await save({ ...submission, period: '2026-03' })).status, 404);
  assert.equal((await save({ ...submission, period: '2026-04' })).status, 422);
  assert.deepEqual((await read(submission.period)).report?.reviews, []);
  const note = "تأكد من وقت الإغلاق '";
  const response = await save({ ...submission, note: '  ' + note + '\n' });
  assert.equal(response.status, 201);
  assert.equal((await read(submission.period)).report?.reviews[0].note, note);
  for (const [index, boundary] of ['😀'.repeat(3), '😀'.repeat(500)].entries()) {
    assert.equal(
      (await save({ ...submission, expectedRevision: index + 1, note: boundary })).status,
      201,
    );
  }
});

test('history survives reopening and returns the newest 20 reviews without losing the revision count', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sla-review-'));
  try {
    await t.test('create 21 versions', async (writer) => {
      const { save } = await start(writer, dir);
      for (let i = 0; i < 21; i++) {
        const response = await save({
          ...submission,
          expectedRevision: i,
          note: `Review ${i + 1}`,
        });
        assert.equal(response.status, 201);
        await response.json();
      }
    });
    await t.test('read the same database', async (reader) => {
      const { read, save } = await start(reader, dir);
      const { report } = await read(submission.period);
      assert.ok(report);
      assert.equal(report.summary.total, 100);
      assert.equal(report.summary.revision, 21);
      assert.deepEqual(
        report.reviews.map((review) => review.revision),
        Array.from({ length: 20 }, (_, i) => 21 - i),
      );
      assert.equal(report.reviews[0].note, 'Review 21');
      assert.equal((await save(submission)).status, 409);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a partial restore cannot replace a saved review with a fresh sample', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'sla-restore-'));
  const dataDir = join(root, 'database');
  t.after(() => rm(root, { recursive: true, force: true }));
  await t.test('save and close', async (writer) => {
    const { save } = await start(writer, dataDir);
    assert.equal((await save(submission)).status, 201);
  });

  // Hold back one file at a time from this closed test database.
  for (const file of ['PG_VERSION', 'global/pg_control']) {
    const original = join(dataDir, file);
    const held = join(root, 'held');
    await rename(original, held);
    await assert.rejects(
      createApp({ dataDir }).then((app) => app.close()),
      /SLA_DATA_DIR.*restore/i,
    );
    await assert.rejects(stat(original), { code: 'ENOENT' });
    await rename(held, original);
  }
  await t.test('the complete restore still opens', async (reader) => {
    const { read } = await start(reader, dataDir);
    const { report } = await read(submission.period);
    assert.equal(report?.summary.revision, 1);
    assert.equal(report?.reviews[0].note, submission.note);
  });
});

test('GraphQL limits the request to one bounded read operation', async (t) => {
  const { post } = await start(t);
  for (const body of [
    { query: '{' },
    { query: '{periods {secret}}' },
    { query: '{__schema {types {name}}}' },
    { query: 'mutation {change}' },
    { query: 'query A {periods {total}} query B {periods {total}}' },
    { query: '{extra: periods {total}}' },
    { query: '{periods {total {total}}}' },
    { query: '{periods {' + 'total '.repeat(310) + '}}' },
    { query, variables: [] },
    { query, variables: { period: 202606 } },
    { query },
  ]) {
    const response = await post('/graphql', body);
    assert.equal(response.status, 400);
    assert.ok(Array.isArray(((await response.json()) as { errors: unknown }).errors));
  }
});

test('loopback guard checks the host, port, origin, JSON type and body size', async (t) => {
  const { url, post, save } = await start(t);
  assert.deepEqual(await (await fetch(url + '/api/health')).json(), { ok: true });
  const wrongHost = await new Promise<number | undefined>((resolve, reject) => {
    get(url + '/api/health', { headers: { Host: '127.0.0.1:1' } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(wrongHost, 403);
  assert.equal(
    (await post('/api/reviews', submission, { Origin: 'https://example.invalid' })).status,
    403,
  );
  assert.equal(
    (await post('/api/reviews', submission, { 'Content-Type': 'text/plain' })).status,
    415,
  );
  assert.equal((await fetch(url + '/api/reviews')).status, 405);
  assert.equal((await save({ ...submission, note: 'a'.repeat(17000) })).status, 413);
  const bad = await fetch(url + '/api/reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{',
  });
  assert.equal(bad.status, 400);
  assert.equal((await save(submission)).status, 201);
});

test('policy check recalculates the proposal without changing a report or writing a review', async (t) => {
  const { read, post, url } = await start(t);
  const period = '2026-06';
  const policy = { targetPct: 90, limitMinutes: 55, countCancelled: false };
  const dated = { ...policy, effectiveOn: '2026-06-16' };
  const before = await read(period);
  const path = '/api/policy-check';
  const check = (body: unknown) => post(path, body);
  const whole = await check({ period, policy });
  assert.equal(whole.status, 200);
  assert.equal((await whole.json()).onTime, 80);
  const proposal = await check({ period, policy: dated });
  assert.equal(proposal.status, 200);
  assert.deepEqual(await proposal.json(), {
    period,
    policy: dated,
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
  });
  const original = await check({ period, policy: { ...policy, limitMinutes: null } });
  assert.equal((await original.json()).onTime, 85);
  for (const invalid of [
    null,
    { period },
    { period, policy, note: 'unneeded' },
    { period: '0000-01', policy },
    { period, policy: { ...dated, limitMinutes: null } },
    { period, policy: { ...policy, targetPct: 0 } },
    { period, policy: { ...policy, countCancelled: 'false' } },
    { period, policy: { ...policy, limitMinutes: 1441 } },
    { period, policy: { ...policy, effectiveOn: '2026-06-31' } },
    { period, policy: { ...policy, unknown: 1 } },
    { period: '2026-05', policy: dated },
  ])
    assert.equal((await check(invalid)).status, 400);
  assert.equal((await check({ period: '2026-07', policy })).status, 404);
  assert.equal(
    (await post(path, { period, policy }, { Origin: 'https://example.org' })).status,
    403,
  );
  assert.equal((await fetch(url + path)).status, 405);
  assert.deepEqual(await read(period), before);
});
