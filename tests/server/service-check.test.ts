import assert from 'node:assert/strict';
import test from 'node:test';
import { winner } from '../../scripts/service-check.js';
import type { Submission } from '../../src/shared/contract.js';

const writes = Array.from({ length: 8 }, (_, i): Submission => ({
  period: '2026-06',
  expectedRevision: 0,
  decision: 'flagged',
  note: `Synthetic reviewer ${i + 1}`,
  followUp: { team: 'quality', task: 'deadlines', dueOn: `2026-07-0${i + 1}` },
}));
const review = {
  revision: 1,
  decision: writes[5].decision,
  note: writes[5].note,
  followUp: writes[5].followUp,
  createdAt: '2026-07-01T12:00:00.000Z',
};
const saved = { status: 201, body: review };
const rejected = { status: 409, body: { error: 'Review version mismatch. Reload before saving.' } };
const replies: Parameters<typeof winner>[1] = writes.map((_, i) => (i === 5 ? saved : rejected));

test('the 201 receipt must identify its own writer, even if the first writer lost', () => {
  assert.deepEqual(winner(writes, replies), { review, writer: 6, created: 1, conflicts: 7 });
  for (const change of [
    { note: writes[0].note },
    { followUp: writes[0].followUp },
    { followUp: null },
    { revision: 2 },
    { decision: 'acknowledged' },
    { createdAt: 'tomorrow' },
    { createdAt: undefined },
  ]) {
    assert.throws(() =>
      winner(writes, replies.with(5, { status: 201, body: { ...review, ...change } })),
    );
  }
});

test('a second success, missing receipt or unrelated 409 fails the service check', () => {
  const missing = replies.slice();
  delete missing[0];
  for (const invalid of [
    replies.with(0, saved),
    replies.with(5, rejected),
    missing,
    replies.slice(1),
    replies.with(0, { status: 409, body: { error: 'Another conflict' } }),
    replies.with(0, { status: 500, body: rejected.body }),
    replies.with(5, { status: 201, body: null }),
  ]) {
    assert.throws(() => winner(writes, invalid));
  }
});
