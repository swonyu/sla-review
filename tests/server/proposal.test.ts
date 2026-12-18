import assert from 'node:assert/strict';
import test from 'node:test';
import { readPolicyLink, ruleFragment } from '../../src/client/policyLink.js';
import { openDatabase, queries } from '../../src/server/database.js';
import { checkProposal } from '../../src/server/proposal.js';
import { evaluatePolicy, validEffectiveOn } from '../../src/shared/policy.js';

const period = '2026-06';
const policy = Object.freeze({
  targetPct: 90,
  limitMinutes: 55,
  countCancelled: false,
  effectiveOn: '2026-06-16',
});

test('rule links keep legacy dates optional and reject ambiguous or invalid changes', () => {
  const path = '#policy/2026-06/90/55/exclude/2026-06-16';
  assert.equal(ruleFragment(period, policy), path);
  assert.deepEqual(readPolicyLink(path), { period, key: path, policy });
  assert.ok(validEffectiveOn('2028-02', '2028-02-29'));
  assert.ok(!validEffectiveOn('2026-02', '2026-02-29'));
  for (const effectiveOn of [
    '2026-06-00',
    '2026-06-31',
    '2026-05-31',
    '2026-06-1',
    '2026-06-16Z',
  ]) {
    const invalid = { ...policy, effectiveOn };
    assert.equal(readPolicyLink(ruleFragment(period, invalid)), null);
    assert.throws(() => evaluatePolicy([], invalid, period), RangeError);
  }
  assert.equal(readPolicyLink(path.replace('/55/', '/original/')), null);
  assert.throws(() => evaluatePolicy([], policy), RangeError);
});

test('one microsecond across Riyadh midnight changes which deadline applies', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  // Same closing month, mixed old limits. Neither the closing time nor a
  // timezone conversion rounded to milliseconds can decide the opening day.
  await db.exec(`INSERT INTO tickets VALUES
    ('A','2026-06-15 20:59:59.999999Z','2026-06-15 21:59:59.999999Z',60,false),
    ('B','2026-06-15 21:00:00Z','2026-06-15 21:55:00.000001Z',60,false),
    ('C','2026-06-15 21:00:00Z','2026-06-15 21:55:00Z',50,false),
    ('D','2026-06-15 20:30:00Z','2026-06-15 21:01:00Z',30,false),
    ('E','2026-06-15 21:00:00Z','2026-06-15 21:15:00Z',60,true),
    ('F','2026-06-30 20:59:59Z','2026-06-30 21:00:00Z',60,false)`);
  const report = await db.transaction((tx) => queries(tx).report({ period }));
  assert.ok(report);
  const proposal = { ...policy, targetPct: 75 };
  const result = evaluatePolicy(report.tickets, proposal, period);
  assert.deepEqual(
    result.changes.map((c) => [c.ticket.id, c.outcome]),
    [
      ['C', 'on_time'],
      ['B', 'late'],
    ],
  );
  assert.deepEqual(
    [result.affected, result.preserved, result.onTime, result.eligible],
    [2, 2, 2, 4],
  );
  assert.equal(result.minimumLimitMinutes, 56);
  assert.equal(
    evaluatePolicy(report.tickets, { ...proposal, targetPct: 100 }, period).minimumLimitMinutes,
    null,
  );
  assert.equal(
    evaluatePolicy(report.tickets, { ...proposal, targetPct: 25 }, period).minimumLimitMinutes,
    1,
  );
  assert.deepEqual(await checkProposal(db, { period, policy: proposal }), {
    status: 200,
    body: {
      period,
      policy: proposal,
      total: 5,
      originalEligible: 4,
      originalOnTime: 2,
      eligible: 4,
      onTime: 2,
      affected: 2,
      preserved: 2,
      changedIds: ['C', 'B'],
      rate: 50,
      meetsTarget: false,
    },
  });
});

test('SQL and browser agree at every sample day boundary with both cancellation rules', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  for (const month of ['2026-04', '2026-05', '2026-06']) {
    const report = await db.transaction((tx) => queries(tx).report({ period: month }));
    assert.ok(report);
    const { summary } = report;
    const before = structuredClone(report);
    for (let day = 1; day <= (month === '2026-05' ? 31 : 30); day++) {
      const effectiveOn = month + '-' + String(day).padStart(2, '0');
      for (const countCancelled of [false, true]) {
        const rule = {
          ...policy,
          effectiveOn,
          countCancelled,
          limitMinutes: month === '2026-05' ? 71 : 55,
        };
        const impact = evaluatePolicy(report.tickets, rule, month);
        const { onTime, eligible, affected, preserved, rate, meetsTarget } = impact;
        assert.deepEqual(await checkProposal(db, { period: month, policy: rule }), {
          status: 200,
          body: {
            period: month,
            policy: rule,
            total: summary.total,
            originalEligible: summary.eligible,
            originalOnTime: summary.onTime,
            onTime,
            eligible,
            affected,
            preserved,
            rate,
            meetsTarget,
            changedIds: impact.changes.map(({ ticket }) => ticket.id),
          },
        });
        if (month === '2026-05' && day === 31) assert.equal(impact.minimumLimitMinutes, null);
      }
    }
    assert.deepEqual(report, before);
    assert.deepEqual(await db.transaction((tx) => queries(tx).report({ period: month })), before);
  }
});
