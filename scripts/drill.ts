// Run only against a sample created here. No paths, host names or credentials are accepted.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evidenceFor, jsonText } from '../src/client/evidence.js';
import { createApp } from '../src/server/app.js';
import type { Report, Submission } from '../src/shared/contract.js';
import { readEvidence } from './audit.mjs';
import { Interrupted, interruptible } from './interrupt.js';

let step = 'creating the temporary folder';
const query = `{
  report(period: "2026-06") {
    summary { period total onTime late cancelled eligible targetPct reportedPct adjustedPct meetsTarget revision }
    tickets { id openedAt closedAt limitMinutes elapsedMinutes cancelled outcome }
    reviews { revision decision note createdAt followUp { team task dueOn } }
  }
}`;
const review: Submission = {
  period: '2026-06',
  expectedRevision: 0,
  decision: 'flagged',
  note: 'Check the eight excluded tickets.',
  followUp: { team: 'reporting', task: 'exclusions', dueOn: '2026-07-03' },
};

async function snapshot(dataDir: string, createReview: boolean) {
  const app = await createApp({ dataDir });
  try {
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    const address = app.server.address();
    assert(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const post = (path: string, input: object) =>
      fetch(origin + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify(input),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });

    if (createReview) {
      const save = async (input: Submission) => {
        const response = await post('/api/reviews', input);
        await response.arrayBuffer();
        return response.status;
      };
      assert.equal(await save(review), 201);
      assert.equal(await save({ ...review, note: 'Older tab.' }), 409);
      console.log('Saved June revision 1. The stale write returned HTTP 409.');
    }

    const response = await post('/graphql', { query });
    assert.equal(response.status, 200);
    const { data, errors } = (await response.json()) as {
      data: { report: Report };
      errors?: unknown;
    };
    assert.equal(errors, undefined);
    const report = data.report;
    assert.equal(report.summary.revision, 1);
    assert.equal(report.reviews.length, 1);
    assert.equal(report.reviews[0].note, review.note);
    assert.deepEqual(report.reviews[0].followUp, review.followUp);
    const bytes = new TextEncoder().encode(jsonText(evidenceFor(report)));
    readEvidence(bytes);
    assert.equal(report.tickets.length, 100);
    return { reviews: report.reviews, digest: createHash('sha256').update(bytes).digest('hex') };
  } finally {
    await app.close();
  }
}

async function drill(signal: AbortSignal) {
  const root = await mkdtemp(join(tmpdir(), 'sla-drill-'));
  try {
    const original = join(root, 'original');
    const copy = join(root, 'copy');
    step = 'saving the first revision and rejecting the stale write';
    const before = await snapshot(original, true);
    signal.throwIfAborted();
    // Copy a closed database. Never remove a file from a working store.
    step = 'copying the closed sample';
    await cp(original, copy, { recursive: true, errorOnExist: true, force: false });
    signal.throwIfAborted();
    const marker = join(copy, 'PG_VERSION');
    const held = join(root, 'held');
    await rename(marker, held);
    step = 'rejecting the incomplete copy';
    await assert.rejects(
      createApp({ dataDir: copy }).then((app) => app.close()),
      /SLA_DATA_DIR.*PG_VERSION.*restore/i,
    );
    signal.throwIfAborted();
    console.log('Stopped the incomplete copy before startup. PG_VERSION was missing.');
    step = 'restoring and comparing the complete copy';
    await rename(held, marker);

    const after = await snapshot(copy, false);
    assert.deepEqual(after, before);
    return after.digest;
  } finally {
    const previous = step;
    step = 'removing the temporary files';
    await rm(root, { recursive: true, force: true });
    step = previous;
  }
}

if (process.argv.length !== 2) {
  console.error('Run npm run drill with no arguments. This check uses its own temporary sample.');
  process.exitCode = 2;
} else {
  try {
    const digest = await interruptible(drill);
    console.log(
      'Reopened the complete copy. The review, assignment and all 100 June tickets match.',
    );
    console.log('June evidence SHA-256', digest);
  } catch (error) {
    if (error instanceof Interrupted) {
      console.error(error.message);
      process.exitCode = error.exitCode;
    } else {
      console.error(`Recovery check failed while ${step}. Run npm test for diagnostics.`);
      process.exitCode = 1;
    }
  }
}
