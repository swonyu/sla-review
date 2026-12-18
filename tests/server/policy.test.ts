import assert from 'node:assert/strict';
import test from 'node:test';
import { openDatabase, queries } from '../../src/server/database.js';
import type { Ticket } from '../../src/shared/contract.js';
import { evaluatePolicy } from '../../src/shared/policy.js';

const original = Object.freeze({ targetPct: 90, limitMinutes: null, countCancelled: false });

test('original policy matches PostgreSQL across the three months before simulations', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());

  async function baseline(period: string, minimum: number | null, gap: number | null) {
    const report = await db.transaction((tx) => queries(tx).report({ period }));
    assert.ok(report);
    const { onTime, eligible, adjustedPct, meetsTarget, targetPct } = report.summary;
    assert.equal(targetPct, original.targetPct);
    const { nearest, minimumLimitMinutes, ...score } = evaluatePolicy(report.tickets, original);
    assert.deepEqual(score, {
      onTime,
      eligible,
      rate: adjustedPct,
      meetsTarget,
      minimumOnTime: minimum,
      shortfall: gap,
      changes: [],
      preserved: 0,
      affected: 0,
    });
    assert.equal(nearest.length, gap ?? 0);
    return { tickets: report.tickets, nearest, minimumLimitMinutes };
  }

  const may = await baseline('2026-05', 33, 3);
  assert.equal(may.minimumLimitMinutes, 71);
  assert.deepEqual(
    may.nearest.map((row) => row.overrunMs / 60_000),
    [1, 6, 11],
  );
  const longer = evaluatePolicy(may.tickets, { ...original, limitMinutes: 71 });
  assert.equal(longer.onTime, 33);
  assert.equal(longer.meetsTarget, true);
  assert.equal(longer.shortfall, 0);
  assert.deepEqual(longer.nearest, []);
  assert.deepEqual(
    longer.changes.map((row) => row.ticket.id),
    ['T-2605-017', 'T-2605-024', 'T-2605-031'],
  );

  const june = await baseline('2026-06', 83, 0);
  assert.equal(june.minimumLimitMinutes, 58);
  const stricter = evaluatePolicy(june.tickets, { ...original, targetPct: 95 });
  assert.equal(stricter.shortfall, 3);
  assert.equal(stricter.minimumLimitMinutes, 71);
  assert.equal(stricter.nearest.length, 3);
  assert.deepEqual(stricter.changes, []);
  const counted = evaluatePolicy(june.tickets, { ...original, countCancelled: true });
  assert.equal(counted.rate, 85);
  assert.equal(counted.minimumLimitMinutes, 81);
  assert.equal(counted.meetsTarget, false);
  assert.equal(counted.changes.length, 8);
  assert.ok(
    counted.changes.every(
      ({ ticket, outcome }) => ticket.cancelled && outcome === 'counted_cancelled',
    ),
  );

  const april = await baseline('2026-04', null, null);
  assert.equal(april.minimumLimitMinutes, null);
  const misses = evaluatePolicy(april.tickets, { ...original, countCancelled: true });
  assert.equal(misses.rate, 0);
  assert.equal(misses.minimumLimitMinutes, null);
  assert.equal(misses.meetsTarget, false);
  assert.equal(misses.shortfall, 8);
  assert.deepEqual(misses.nearest, []);
});

const hour = 60 * 60_000;

// Round the display field to catch comparisons based on it.
function closure(id: string, elapsedMs: number, limitMinutes: number, outcome: Ticket['outcome']) {
  return Object.freeze({
    id,
    openedAt: '2026-06-01T00:00:00.000Z',
    closedAt: new Date(Date.UTC(2026, 5, 1) + elapsedMs).toISOString(),
    elapsedMinutes: Math.round(elapsedMs / 60_000),
    limitMinutes,
    outcome,
    cancelled: false,
  });
}

test('mixed deadlines use exact milliseconds and keep input order separate from nearest misses', () => {
  const b = closure('b', hour + 1, 61, 'on_time');
  const a = closure('a', hour + 1, 60, 'late');
  const d = closure('d', hour - 1, 59, 'late');
  const c = closure('c', hour, 60, 'on_time');
  const tickets = Object.freeze([b, a, d, c]);
  const mixed = evaluatePolicy(tickets, original);
  assert.deepEqual(mixed.changes, []);
  assert.equal(mixed.minimumLimitMinutes, 61);
  const impact = evaluatePolicy(tickets, { ...original, limitMinutes: 60, targetPct: 100 });
  assert.equal(impact.onTime, 2);
  assert.equal(impact.minimumLimitMinutes, 61);
  assert.deepEqual(impact.changes, [
    { ticket: b, outcome: 'late', limitMinutes: 60 },
    { ticket: d, outcome: 'on_time', limitMinutes: 60 },
  ]);
  assert.deepEqual(impact.nearest, [
    { ticket: a, overrunMs: 1, limitMinutes: 60 },
    { ticket: b, overrunMs: 1, limitMinutes: 60 },
  ]);
});

test('a uniform limit is bounded by one day and cannot turn cancellations into successes', () => {
  const instant = closure('instant', 0, 1, 'on_time');
  const day = closure('day', 24 * hour, 1440, 'on_time');
  const beyond = closure('beyond', 24 * hour + 1, 1440, 'late');
  const cancelled = { ...instant, id: 'cancelled', cancelled: true, outcome: 'cancelled' } as const;
  assert.equal(evaluatePolicy([instant], original).minimumLimitMinutes, 1);
  assert.equal(evaluatePolicy([day], original).minimumLimitMinutes, 1440);
  assert.equal(evaluatePolicy([beyond], original).minimumLimitMinutes, null);
  const counted = evaluatePolicy([instant, cancelled], { ...original, countCancelled: true });
  assert.equal(counted.minimumLimitMinutes, null);
});

test('half tenths round up but a rounded 90 percent does not turn 188 of 209 into a pass', () => {
  const rows = Array.from({ length: 209 }, (_, i) =>
    i < 188 ? closure(String(i), hour, 60, 'on_time') : closure(String(i), hour + 1, 60, 'late'),
  );
  assert.equal(evaluatePolicy(rows.slice(187, 203), original).rate, 6.3);
  const result = evaluatePolicy(rows, original);
  assert.equal(result.rate, 90);
  assert.equal(result.meetsTarget, false);
  assert.equal(result.minimumOnTime, 189);
  assert.equal(result.shortfall, 1);
});

test('invalid settings are rejected even without eligible tickets', () => {
  const invalid = {
    targetPct: [0, 101, 99.5, NaN, Infinity, '90'],
    limitMinutes: [0, 1441, 1.5, NaN, Infinity, '60', undefined],
    countCancelled: [null, 1, 'false'],
  };
  for (const [key, values] of Object.entries(invalid)) {
    for (const value of values) {
      assert.throws(() => evaluatePolicy([], { ...original, [key]: value }), RangeError);
    }
  }
});
