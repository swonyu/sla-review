import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EvidenceError, verifyBytes } from '../../scripts/audit.mjs';
import { verify, describeRate } from '../../scripts/verify.mjs';
import { openDatabase, queries } from '../../src/server/database.ts';
import { evidenceFor } from '../../src/client/evidence.ts';

test('exports replay independently with no private comments', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  const fixtures = await db.transaction(async (tx) => {
    const q = queries(tx);
    const reports = [];
    for (const { period } of await q.periods()) reports.push(await q.report({ period }));
    return reports;
  });
  assert.deepEqual(
    fixtures.map(({ summary }) => summary.period),
    ['2026-06', '2026-05', '2026-04'],
  );
  for (const report of fixtures) {
    report.reviews = [{ revision: 1, note: 'private sample comment' }];
    const json = JSON.stringify(evidenceFor(report));
    assert.doesNotMatch(json, /private sample|reviews|revision/);
    const result = verify(JSON.parse(json));
    assert.deepEqual(verifyBytes(new TextEncoder().encode(json)), result);
    const { period, adjustedPct, meetsTarget } = result;
    assert.deepEqual(
      [adjustedPct, meetsTarget],
      {
        '2026-06': [92.4, true],
        '2026-05': [83.3, false],
        '2026-04': [null, null],
      }[period],
    );
  }
  const changes = [
    (b) => {
      b.tickets[0].id = 'T-2605-001';
    },
    (b) => {
      b.summary.onTime += 1;
    },
    (b) => {
      b.summary.adjustedPct = 100;
    },
    (b) => {
      b.summary.meetsTarget = false;
    },
    (b) => {
      b.summary.targetPct = 80;
    },
    (b) => {
      b.tickets.pop();
    },
    (b) => {
      b.tickets[0].closedAt = '2026-05-31T20:59:59.999Z';
    },
    (b) => {
      b.tickets[0].closedAt = '2026-05-31T21:00:00.001Z';
    },
    (b) => {
      b.tickets[0].cancelled = true;
    },
    (b) => {
      b.tickets[1].id = b.tickets[0].id;
    },
    (b) => {
      b.rule.exclude = 'late';
    },
  ];
  for (const change of changes) {
    const bundle = evidenceFor(fixtures[0]);
    change(bundle);
    assert.throws(() => verify(bundle), EvidenceError);
  }
});

test('a displayed 90 percent never hides a narrow miss', () => {
  assert.equal(
    describeRate({
      onTime: 188,
      eligible: 209,
      adjustedPct: 90,
      targetPct: 90,
      meetsTarget: false,
    }),
    '188/209 rounds to 90.0% · below target before rounding',
  );
});
