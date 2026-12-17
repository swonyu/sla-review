import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compareBytes, ComparisonError, inspectBytes } from '../../scripts/compare.mjs';

const source = readFileSync(new URL('../../examples/july.json', import.meta.url));
const complete = readFileSync(new URL('../../examples/july-report.json', import.meta.url));
const shorter = readFileSync(new URL('../../examples/july-missing-midnight.json', import.meta.url));
const bytes = (value) => Buffer.from(JSON.stringify(value));

test('only differences have a lookup and an absent ticket has one null side', () => {
  const id = 'T-2607-001';
  const midnight = {
    openedAt: '2026-06-30T20:00:00.000Z',
    closedAt: '2026-06-30T21:00:00.000Z',
    limitMinutes: 60,
    cancelled: false,
    outcome: 'on_time',
    elapsedMs: 3_600_000,
    marginMs: 0,
  };
  const missing = inspectBytes(source, shorter);
  assert.deepEqual(missing.detail(id), { id, source: midnight, evidence: null });
  assert.equal(missing.detail('T-2607-002'), null);
  assert.equal(missing.detail('T-2607-999'), null);
  assert.equal(inspectBytes(source, complete).detail(id), null);

  const extra = inspectBytes(bytes(JSON.parse(source).slice(1)), complete);
  assert.deepEqual(extra.detail(id), { id, source: null, evidence: midnight });
});

test('one millisecond changes a deadline verdict and edits to details cannot change the files', () => {
  const rows = JSON.parse(source);
  rows[2].closedAt = '2026-07-03T10:30:00.000Z';
  const input = bytes(rows);
  const { detail, comparison } = inspectBytes(input, complete);
  const id = 'T-2607-003';
  assert.deepEqual(comparison.changed, [{ id, fields: ['closedAt'] }]);
  const first = detail(id);
  assert.equal(first.source.elapsedMs, 1_800_000);
  assert.equal(first.source.marginMs, 0);
  assert.equal(first.source.outcome, 'on_time');
  assert.equal(first.evidence.elapsedMs, 1_800_001);
  assert.equal(first.evidence.marginMs, -1);
  assert.equal(first.evidence.outcome, 'late');

  first.id = 'edited';
  first.source.closedAt = 'edited';
  first.evidence.marginMs = 100;
  input.fill(0);
  const next = detail(id);
  assert.equal(next.id, id);
  assert.equal(next.source.closedAt, rows[2].closedAt);
  assert.equal(next.evidence.marginMs, -1);
});

test('matching scores still allow inspection without adding raw values to the comparison', () => {
  const rows = JSON.parse(source);
  rows[10].closedAt = '2026-07-31T20:59:59.998Z';
  const input = bytes(rows.reverse());
  const inspection = inspectBytes(input, complete);
  const result = compareBytes(input, complete);
  assert.deepEqual(result, inspection.comparison);
  assert.deepEqual(result.source, result.evidence);
  assert.deepEqual(result.changed, [{ id: 'T-2607-011', fields: ['closedAt'] }]);
  assert.equal(inspection.detail('T-2607-011').source.marginMs, 2);
  assert.equal(inspection.detail('T-2607-011').evidence.marginMs, 1);
  assert.deepEqual(Object.keys(result).sort(), [
    'changed',
    'evidence',
    'extra',
    'missing',
    'source',
    'status',
    'unchanged',
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(inspection)), { comparison: result });
  assert.doesNotMatch(JSON.stringify(result), /T20:59:59|elapsedMs|marginMs/);
});

test('cancellation overrides the outcome without hiding a positive or negative margin', () => {
  const rows = JSON.parse(source);
  rows[2].cancelled = true;
  rows[4].cancelled = false;
  const { detail } = inspectBytes(bytes(rows), complete);
  const late = detail('T-2607-003');
  assert.equal(late.source.outcome, 'cancelled');
  assert.equal(late.source.marginMs, -1);
  assert.equal(late.evidence.outcome, 'late');
  const early = detail('T-2607-005');
  assert.equal(early.source.outcome, 'on_time');
  assert.equal(early.evidence.outcome, 'cancelled');
  assert.equal(early.evidence.marginMs, 730_000);
});

test('invalid files fail on the same side without exposing raw data or a partial lookup', () => {
  const marker = 'untrusted-value';
  const invalid = JSON.parse(complete);
  invalid.tickets[0].outcome = marker;
  for (const [raw, report, side, code] of [
    [bytes([{ ...JSON.parse(source)[0], id: marker }]), complete, 'source', 'ticket'],
    [source, bytes(invalid), 'evidence', 'outcome'],
    [source, Buffer.alloc(1_000_001), 'evidence', 'size'],
  ]) {
    for (const read of [inspectBytes, compareBytes]) {
      assert.throws(
        () => read(raw, report),
        (error) => {
          assert.ok(error instanceof ComparisonError);
          assert.equal(error.side, side);
          assert.equal(error.code, code);
          assert.ok(!('detail' in error));
          assert.ok(!(error.message + JSON.stringify(error)).includes(marker));
          return true;
        },
      );
    }
  }
});
