import assert from 'node:assert/strict';
import test from 'node:test';
import type { Collection } from 'mongodb';
import { readClosures } from '../src/reader.js';

const start = new Date('2026-06-30T21:00:00.000Z');
const end = new Date('2026-07-31T21:00:00.000Z');
const times = { openedAt: new Date('2026-06-30T20:00:00.000Z'), closedAt: start };
const sample = {
  ticketId: 'T-2607-001',
  times,
  policy: { limitMinutes: 60 },
  status: 'resolved',
};

// Record the actual driver call. The integration test exercises MongoDB's filter and sort.
function fixture(documents: unknown[] | Error) {
  const calls: unknown[][] = [];
  const collection = {
    find(...args: unknown[]) {
      calls.push(args);
      return {
        async toArray() {
          if (documents instanceof Error) throw documents;
          return documents;
        },
      };
    },
  } as unknown as Collection;
  return { collection, calls };
}

test('one bounded, ordered read projects only closure evidence and retains cancellations', async () => {
  const last = new Date(end.getTime() - 1);
  const { collection, calls } = fixture([
    { ...sample, internalNote: 'private', policy: { ...sample.policy, owner: 'private' } },
    { ...sample, ticketId: 'T-2607-002', times: { ...times, closedAt: last }, status: 'cancelled' },
  ]);
  const tickets = await readClosures(collection, start, end);
  assert.deepEqual(calls, [
    [
      { 'times.closedAt': { $gte: start, $lt: end } },
      {
        projection: {
          _id: 0,
          ticketId: 1,
          'times.openedAt': 1,
          'times.closedAt': 1,
          'policy.limitMinutes': 1,
          status: 1,
        },
        sort: { 'times.closedAt': 1, ticketId: 1 },
        limit: 1001,
      },
    ],
  ]);
  assert.deepEqual(tickets, [
    {
      id: 'T-2607-001',
      openedAt: times.openedAt.toISOString(),
      closedAt: start.toISOString(),
      limitMinutes: 60,
      cancelled: false,
    },
    {
      id: 'T-2607-002',
      openedAt: times.openedAt.toISOString(),
      closedAt: last.toISOString(),
      limitMinutes: 60,
      cancelled: true,
    },
  ]);
});

test('invalid or reversed windows never reach the driver', async () => {
  const { collection, calls } = fixture([]);
  for (const [from, to] of [
    [start, start],
    [end, start],
    [new Date(NaN), end],
  ]) {
    await assert.rejects(readClosures(collection, from, to), /range/);
  }
  assert.equal(calls.length, 0);
});

test('one malformed or duplicate closure rejects the entire result without quoting source data', async () => {
  const other = { ...sample, ticketId: 'T-2607-002' };
  for (const change of [
    { ticketId: sample.ticketId },
    { ticketId: 'private' },
    { status: 'private' },
    { times: [times] },
    { times: { ...times, closedAt: end } },
    { times: { ...times, closedAt: new Date(start.getTime() - 1) } },
    { times: { ...times, openedAt: times.openedAt.toISOString() } },
    { times: { ...times, closedAt: new Date(NaN) } },
    { times: { ...times, openedAt: end } },
    { policy: null },
    { policy: { limitMinutes: '60' } },
    { policy: { limitMinutes: 0.5 } },
    { policy: { limitMinutes: 0 } },
    { policy: { limitMinutes: 1441 } },
  ]) {
    const { collection } = fixture([sample, { ...other, ...change }]);
    await assert.rejects(readClosures(collection, start, end), {
      message: 'MongoDB returned an invalid or duplicate closure.',
    });
  }
});

test('an empty month or a 1001st document cannot produce a partial report', async () => {
  const rows = Array.from({ length: 1000 }, (_, n) => ({
    ...sample,
    ticketId: 'T-2607-' + String(n).padStart(3, '0'),
  }));
  assert.equal((await readClosures(fixture(rows).collection, start, end)).length, 1000);
  for (const documents of [[], [...rows, sample]]) {
    await assert.rejects(readClosures(fixture(documents).collection, start, end), /1 to 1000/);
  }
});

test('driver errors never include connection details', async () => {
  const { collection } = fixture(new Error('private host'));
  await assert.rejects(readClosures(collection, start, end), {
    message: 'Could not read closures from MongoDB.',
  });
});
