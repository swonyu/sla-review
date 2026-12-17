import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareBytes, ComparisonError } from '../../scripts/compare.mjs';
import { reconcile } from '../../scripts/reconcile.ts';

const source = readFileSync(new URL('../../examples/july.json', import.meta.url));
const evidence = readFileSync(new URL('../../examples/july-report.json', import.meta.url));
const rows = JSON.parse(source);
const report = JSON.parse(evidence);
const bytes = (value) => Buffer.from(JSON.stringify(value));

test('matching uses IDs and exact values regardless of row order and JSON spelling', () => {
  const reordered = JSON.stringify([...rows].reverse()).replace(
    '"limitMinutes":60',
    '"limitMinutes":6e1',
  );
  const input = Buffer.from(reordered.padEnd(1_000_000));
  assert.deepEqual(compareBytes(input, evidence), {
    status: 'match',
    source: report.summary,
    evidence: report.summary,
    missing: [],
    extra: [],
    changed: [],
    unchanged: 11,
  });
});

test('omitting the midnight closure produces a valid SQL export that misses the target', async () => {
  // 30 June 21:00 UTC is 1 July 00:00 in Riyadh.
  const omitted = await reconcile(rows.slice(1));
  const result = compareBytes(source, bytes(omitted));
  assert.equal(result.status, 'mismatch');
  assert.deepEqual(result.missing, ['T-2607-001']);
  assert.equal(result.unchanged, 10);
  assert.equal(result.source.meetsTarget, true);
  assert.equal(result.evidence.meetsTarget, false);
  assert.equal(result.evidence.adjustedPct, 88.9);
});

test('identical summaries can hide swapped IDs and millisecond changes', () => {
  const copy = structuredClone(rows);
  copy[1].closedAt = '2026-07-02T07:21:30.001Z';
  copy[3].openedAt = '2026-07-07T06:28:00.001Z';
  copy[3].limitMinutes = 44;
  copy[5].id = 'T-2607-099';
  copy[7].id = 'T-2607-098';
  const reversed = { ...report, tickets: [...report.tickets].reverse() };
  const result = compareBytes(bytes(copy.reverse()), bytes(reversed));
  assert.equal(result.status, 'mismatch');
  assert.deepEqual(result.source, result.evidence);
  assert.deepEqual(result.missing, ['T-2607-098', 'T-2607-099']);
  assert.deepEqual(result.extra, ['T-2607-006', 'T-2607-008']);
  assert.deepEqual(result.changed, [
    { id: 'T-2607-002', fields: ['closedAt'] },
    { id: 'T-2607-004', fields: ['openedAt', 'limitMinutes'] },
  ]);
  assert.equal(result.unchanged, 7);
  assert.deepEqual(compareBytes(bytes(copy.reverse()), evidence), result);
});

test('cancellations and different closing months keep separate counts and verdicts', () => {
  const all = Array.from({ length: 1000 }, (_, i) => ({
    ...rows[0],
    id: 'T-2607-' + String(i).padStart(3, '0'),
    cancelled: true,
  }));
  const result = compareBytes(bytes(all), evidence);
  assert.equal(result.source.total, 1000);
  assert.equal(result.source.meetsTarget, null);
  assert.equal(result.source.adjustedPct, null);
  assert.equal(result.missing.length, 989);
  assert.deepEqual(result.changed[0], { id: 'T-2607-001', fields: ['cancelled'] });
  const june = [{ ...rows[0], id: 'T-2606-001', closedAt: '2026-06-30T20:59:59.999Z' }];
  const different = compareBytes(bytes(june), evidence);
  assert.equal(different.status, 'mismatch');
  assert.equal(different.source.period, '2026-06');
  assert.equal(different.evidence.period, '2026-07');
  assert.deepEqual(different.missing, ['T-2606-001']);
  assert.equal(different.extra.length, 11);
  assert.equal(different.unchanged, 0);
});

test('invalid source files fail as a whole and never become reported differences', () => {
  const raw = JSON.stringify(rows);
  const first = rows[0];
  const bad = (change) => bytes([{ ...first, ...change }]);
  for (const [input, code] of [
    [Buffer.alloc(1_000_001), 'size'],
    [Buffer.from([0xff]), 'json'],
    [Buffer.from(raw.replace('"id":', '"\\u0069d":"private-marker","id":')), 'json'],
    [Buffer.from(raw.replace('"limitMinutes":60', '"limitMinutes":60.000000000000001')), 'json'],
    [bytes([]), 'count'],
    [bytes(Array(1001).fill(first)), 'count'],
    [bytes([first, first]), 'duplicate'],
    [bad({ id: 'private-marker' }), 'ticket'],
    [bad({ note: 'private-marker' }), 'ticket'],
    [bad({ outcome: 'on_time' }), 'ticket'],
    [bad({ cancelled: 0 }), 'ticket'],
    [bad({ limitMinutes: 0 }), 'limit'],
    [bad({ limitMinutes: 1441 }), 'limit'],
    [bad({ openedAt: '2026-02-29T09:00:00.000Z' }), 'time'],
    [bad({ openedAt: '2026-06-30T21:00:00.001Z' }), 'time'],
    [bad({ openedAt: '2026-06-30T20:00:00Z' }), 'time'],
    [bad({ closedAt: '2099-12-31T21:00:00.000Z', id: 'T-0001-001' }), 'period'],
    [bad({ id: 'T-2606-001' }), 'period'],
    [
      bytes([first, { ...first, id: 'T-2606-001', closedAt: '2026-06-30T20:59:59.999Z' }]),
      'period',
    ],
  ]) {
    assert.throws(
      () => compareBytes(input, evidence),
      (error) => {
        assert.ok(error instanceof ComparisonError);
        assert.equal(error.side, 'source');
        assert.equal(error.code, code);
        assert.doesNotMatch(error.message + JSON.stringify(error), /private-marker/);
        return true;
      },
    );
  }
});

test('a corrupt export reports the existing verification failure with its side', () => {
  const edited = evidence.toString().replace('10:30:00.001Z', '10:30:00.000Z');
  assert.throws(() => compareBytes(source, Buffer.from(edited)), {
    name: 'ComparisonError',
    side: 'evidence',
    code: 'outcome',
    ticketId: 'T-2607-003',
    expectedOutcome: 'on_time',
    reportedOutcome: 'late',
  });
  const stale = bytes({ ...report, tickets: report.tickets.slice(1) });
  assert.throws(() => compareBytes(source, stale), { side: 'evidence', code: 'summary' });
  assert.throws(() => compareBytes(source, Buffer.alloc(1_000_001)), {
    side: 'evidence',
    code: 'size',
  });
});

test('Node CLI distinguishes match, mismatch and unreadable or invalid input without exposing paths', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'compare-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../../scripts/compare-files.mjs', import.meta.url));
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', timeout: 5000 });
  const raw = join(dir, 'source.json');
  const exported = join(dir, 'export.json');
  const marker = join(dir, 'private-marker.json');
  writeFileSync(raw, source);
  writeFileSync(exported, evidence);
  const match = run(raw, exported);
  assert.equal(match.status, 0);
  assert.equal(match.stderr, '');
  assert.match(match.stdout, /Match · 11 unchanged/);

  writeFileSync(raw, bytes(rows.slice(1)));
  const difference = run(raw, exported);
  assert.equal(difference.status, 1);
  assert.equal(difference.stderr, '');
  assert.match(difference.stdout, /Source 2026-07 .*8\/9 ≈ 88\.9% · target missed/);
  assert.match(difference.stdout, /Export 2026-07 .*9\/10 = 90% · target met/);
  assert.match(difference.stdout, /Extra in export T-2607-001/);

  function failed(...args) {
    const result = run(...args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /private-marker/);
    return result.stderr;
  }
  assert.match(failed(), /Usage/);
  assert.match(failed(marker, exported), /Invalid source/);
  assert.match(failed(raw, dir), /Invalid export/);
  writeFileSync(marker, bytes([{ ...rows[0], note: 'private-marker' }]));
  assert.match(failed(marker, exported), /Invalid source/);
  assert.match(failed(raw, marker), /Invalid export/);
  writeFileSync(marker, Buffer.alloc(1_000_001));
  assert.match(failed(marker, exported), /1 MB/);
});
