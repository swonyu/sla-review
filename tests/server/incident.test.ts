import assert from 'node:assert/strict';
import test from 'node:test';
import raw from '../../examples/july.json';
import shorter from '../../examples/july-missing-midnight.json';
import complete from '../../examples/july-report.json';
import { compareBytes } from '../../scripts/compare.mjs';
import { julyControls } from '../../scripts/july-fixture.js';
import { checkCutoff, julyIncident } from '../../src/client/incident.js';

const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));
const first = 'T-2607-001';
const midnight = '2026-06-30T21:00:00.000Z';
const end = '2026-07-31T21:00:00.000Z';

test('the original export omits a closure exactly on the deadline at Riyadh midnight', () => {
  const { original, ticket } = julyIncident();
  assert.equal(original.status, 'mismatch');
  assert.deepEqual(original.missing, [first]);
  assert.equal(original.unchanged, 10);
  assert.equal(ticket.id, first);
  assert.equal(ticket.evidence, null);
  assert.equal(ticket.source.openedAt, '2026-06-30T20:00:00.000Z');
  assert.equal(ticket.source.closedAt, midnight);
  assert.equal(ticket.source.marginMs, 0);
  assert.equal(ticket.source.outcome, 'on_time');
  assert.equal(original.source.meetsTarget, true);
  assert.equal(original.evidence.meetsTarget, false);
});

test('a strict start reproduces the short export without proving what caused it', () => {
  const trial = checkCutoff('after');
  assert.equal(trial.status, 'held');
  assert.equal(trial.from, midnight);
  assert.equal(trial.includeStart, false);
  assert.equal(trial.until, end);
  assert.equal(trial.total, 10);
  assert.deepEqual(trial.missing, [first]);
  assert.deepEqual(trial.extra, []);
  assert.equal(trial.replacement, null);
  assert.deepEqual(trial.summary, julyIncident().original.evidence);
  assert.equal(trial.summary.onTime, 8);
  assert.equal(trial.summary.eligible, 9);
  assert.equal(trial.summary.adjustedPct, 88.9);
});

test('UTC returns the right count but swaps midnight for an August ticket with no July rate', () => {
  const trial = checkCutoff('utc');
  assert.equal(trial.status, 'mixed');
  assert.equal(trial.from, '2026-07-01T00:00:00.000Z');
  assert.equal(trial.includeStart, true);
  assert.equal(trial.until, '2026-08-01T00:00:00.000Z');
  assert.equal(trial.total, raw.length);
  assert.deepEqual(trial.missing, [first]);
  assert.deepEqual(trial.extra, ['T-2608-001']);
  assert.equal(trial.summary, null);
  assert.equal(trial.replacement, null);
});

test('the Riyadh window excludes both controls and verifies every replacement field', () => {
  assert.deepEqual(
    julyControls().map((row) => [row.id, row.closedAt]),
    [
      ['T-2606-999', '2026-06-30T20:59:59.999Z'],
      ['T-2608-001', end],
    ],
  );
  const trial = checkCutoff('riyadh');
  assert.equal(trial.status, 'verified');
  assert.equal(trial.from, midnight);
  assert.equal(trial.includeStart, true);
  assert.equal(trial.until, end);
  assert.equal(trial.total, 11);
  assert.deepEqual(trial.missing, []);
  assert.deepEqual(trial.extra, []);
  assert.deepEqual(trial.replacement, compareBytes(bytes(raw), bytes(complete)));
  assert.equal(trial.replacement.status, 'match');
  assert.equal(trial.replacement.unchanged, 11);
  assert.deepEqual(trial.summary, trial.replacement.source);
  assert.equal(trial.summary.onTime, 9);
  assert.equal(trial.summary.eligible, 10);
  assert.equal(trial.summary.adjustedPct, 90);
});

test('dropping the final millisecond instead gives the same 8/9 with different tickets', () => {
  const earlyEnd = raw.filter((row) => Date.parse(row.closedAt) < Date.parse(end) - 1);
  const comparison = compareBytes(bytes(earlyEnd), bytes(shorter));
  assert.deepEqual(comparison.source, comparison.evidence);
  assert.equal(comparison.status, 'mismatch');
  assert.equal(comparison.unchanged, 9);
  assert.deepEqual(comparison.missing, [first]);
  assert.deepEqual(comparison.extra, ['T-2607-011']);
});

test('changing a cutoff cannot replace or mutate a previous result', () => {
  const before = julyIncident();
  const saved = structuredClone(before);
  const verified = checkCutoff('riyadh');
  assert.equal(verified.status, 'verified');
  assert.equal(checkCutoff('after').status, 'held');
  assert.equal(checkCutoff('utc').status, 'mixed');
  assert.equal(Reflect.set(verified.summary, 'total', 0), false);
  assert.equal(Reflect.set(verified.replacement.missing, '0', first), false);
  assert.equal(Reflect.set(before.ticket.source, 'marginMs', -1), false);
  assert.equal(Reflect.set(before.original.evidence, 'adjustedPct', 90), false);
  assert.deepEqual(before, saved);
  assert.deepEqual(julyIncident(), saved);
});
