import assert from 'node:assert/strict';
import test from 'node:test';
import { readPolicyLink, ruleFragment } from '../../src/client/policyLink.js';

test('a rule link carries a sample month and only the three policy settings', () => {
  const period = '2026-05';
  const key = '#policy/2026-05';
  assert.deepEqual(readPolicyLink(key), { period, key });
  for (const policy of [
    { targetPct: 90, limitMinutes: null, countCancelled: false },
    { targetPct: 1, limitMinutes: 1, countCancelled: true },
    { targetPct: 100, limitMinutes: 1440, countCancelled: false },
  ]) {
    const input = { ...policy, note: 'Sample draft', ticket: 'T-2605-001' };
    const fragment = ruleFragment(period, input);
    assert.deepEqual(readPolicyLink(fragment), { key: fragment, period, policy });
  }
});

test('unknown months, partial settings and extra text cannot open a simulation', () => {
  for (const path of [
    '2026-07',
    '2026-05/90/71',
    '2026-05/0/71/exclude',
    '2026-05/101/71/exclude',
    '2026-05/90/0/count',
    '2026-05/90/1441/count',
    '2026-05/90/1e2/count',
    '2026-05/90/71/other',
    '2026-05/90/71/count?note=sample',
    '2026-05/90/71/count/T-2605-001',
  ]) {
    assert.equal(readPolicyLink('#policy/' + path), null, path);
  }
});
