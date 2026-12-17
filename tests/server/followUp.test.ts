import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { openDatabase, queries, submit } from '../../src/server/database.js';
import type { FollowUp, Submission } from '../../src/shared/contract.js';

const period = '2026-06';
const assignment: FollowUp = { team: 'operations', task: 'deadlines', dueOn: '0001-01-01' };
const flag: Submission = {
  period,
  expectedRevision: 0,
  decision: 'flagged',
  note: 'Check deadlines.',
};

test('a failed assignment rolls back the review and the revision remains available', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());

  // Bypass HTTP validation to exercise the database constraint on the second insert.
  await assert.rejects(submit(db, { ...flag, followUp: { ...assignment, dueOn: '10000-01-01' } }), {
    code: '23514',
  });
  const saved = await submit(db, { ...flag, followUp: assignment });
  assert.ok(typeof saved !== 'string');
  assert.equal(saved.revision, 1);
  const report = await db.transaction((tx) => queries(tx).report({ period }));
  assert.deepEqual(report?.reviews, [saved]);
  await assert.rejects(
    db.query(
      `INSERT INTO review_followups (period, revision, team, task, due_on)
       VALUES ('2026-05', 1, 'reporting', 'exclusions', '2026-05-01')`,
    ),
    { code: '23503' },
  );
});

test('old decisions survive migration and completion survives the history window', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sla-migration-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const legacy = new PGlite(dir);
  try {
    await legacy.exec(`
      CREATE TABLE reviews (
        period text NOT NULL,
        revision integer NOT NULL CHECK (revision > 0),
        decision text NOT NULL CHECK (decision IN ('acknowledged', 'flagged')),
        note text NOT NULL CHECK (char_length(note) BETWEEN 3 AND 500),
        created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (period, revision)
      );
      INSERT INTO reviews (period, revision, decision, note)
      VALUES ('2026-06', 1, 'flagged', 'راجع أوقات الإغلاق');
    `);
  } finally {
    await legacy.close();
  }

  const migrated = await openDatabase(dir);
  const followUp = { ...assignment, dueOn: '9999-12-31' };
  try {
    const report = await migrated.transaction((tx) => queries(tx).report({ period }));
    assert.equal(report?.reviews[0].note, 'راجع أوقات الإغلاق');
    assert.equal(report?.reviews[0].followUp, null);
    const saved = await submit(migrated, { ...flag, expectedRevision: 1, followUp });
    assert.ok(typeof saved !== 'string');
  } finally {
    await migrated.close();
  }

  const reopened = await openDatabase(dir);
  try {
    const completed = await submit(reopened, {
      period,
      expectedRevision: 2,
      decision: 'acknowledged',
      followUp: 'complete',
      note: 'Checked all deadlines.',
    });
    assert.ok(typeof completed !== 'string');
    assert.deepEqual(completed.followUp, followUp);
    for (let expectedRevision = 3; expectedRevision < 22; expectedRevision++) {
      const receipt = await submit(reopened, { ...flag, expectedRevision });
      assert.ok(typeof receipt !== 'string' && !Object.hasOwn(receipt, 'followUp'));
    }
    const report = await reopened.transaction((tx) => queries(tx).report({ period }));
    assert.equal(report?.reviews.length, 20);
    assert.deepEqual(report?.reviews.at(-1), completed);
    assert.deepEqual((await reopened.query('SELECT count(*)::int AS total FROM reviews')).rows, [
      { total: 22 },
    ]);
  } finally {
    await reopened.close();
  }
});
