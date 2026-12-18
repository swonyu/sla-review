import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { request, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { evidenceFor, jsonText } from '../src/client/evidence.js';
import { isTimestamp } from '../src/client/reportValidation.js';
import { isRecord } from '../src/server/submission.js';
import type { Report, Review, Submission } from '../src/shared/contract.js';
import { readEvidence } from './audit.mjs';
import { Interrupted, interruptible } from './interrupt.js';

const query = `{
  report(period: "2026-06") {
    summary { period total onTime late cancelled eligible targetPct reportedPct adjustedPct meetsTarget revision }
    tickets { id openedAt closedAt limitMinutes elapsedMinutes cancelled outcome }
    reviews { revision decision note createdAt followUp { team task dueOn } }
  }
}`;
const concurrency = 8;
const batches = 4;
const http = { requests: 0, errors: 0 };
let stage = 'creating temporary storage';

type Reply = { status: number; body: unknown };
const conflict = { status: 409, body: { error: 'Review version mismatch. Reload before saving.' } };

export function winner(writes: Submission[], replies: Reply[]) {
  assert.equal(writes.length, 8);
  assert.equal(replies.length, writes.length);
  const created = replies.filter((r) => r.status === 201);
  assert.equal(created.length, 1);
  const index = replies.indexOf(created[0]);
  const rejected = replies.filter((r) => r.status !== 201);
  assert.equal(rejected.length, writes.length - 1);
  for (const reply of rejected) assert.deepEqual(reply, conflict);

  const { expectedRevision, decision, note, followUp } = writes[index];
  const { body } = created[0];
  assert(isRecord(body) && typeof body.createdAt === 'string' && isTimestamp(body.createdAt));
  assert(followUp && followUp !== 'complete');
  const review = {
    revision: expectedRevision + 1,
    decision,
    note,
    followUp,
    createdAt: body.createdAt,
  };
  assert.deepEqual(body, review);
  return { review, writer: index + 1, created: created.length, conflicts: rejected.length };
}

function digest(report: Report) {
  const bytes = Buffer.from(jsonText(evidenceFor(report)));
  readEvidence(bytes);
  return createHash('sha256').update(bytes).digest('hex');
}

function checkReport(reply: Reply, initial?: Report, review?: Review) {
  const { body } = reply;
  assert.equal(reply.status, 200);
  const { report } = (body as { data: { report: Report } }).data;
  assert.deepEqual(body, { data: { report } });
  assert.equal(report.summary.period, '2026-06');
  assert.equal(report.tickets.length, 100);
  assert.equal(report.summary.revision, review?.revision ?? 0);
  assert.deepEqual(report.reviews, review ? [review] : []);
  if (initial) {
    assert.deepEqual(report.tickets, initial.tickets);
    assert.deepEqual(report.summary, { ...initial.summary, revision: report.summary.revision });
  }
  return report;
}

function client(port: number, signal: AbortSignal) {
  // Direct sockets, no ambient proxy, redirects or connection reuse across restarts.
  return async (path: string, input?: object): Promise<Reply> => {
    http.requests++;
    try {
      const response = await new Promise<IncomingMessage>((accept, reject) => {
        const req = request(
          {
            host: '127.0.0.1',
            port,
            path,
            agent: false,
            method: input ? 'POST' : 'GET',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
          },
          accept,
        );
        req.on('error', reject);
        req.end(JSON.stringify(input));
      });
      response.setEncoding('utf8');
      let text = '';
      for await (const chunk of response) text += chunk;
      const status = response.statusCode;
      assert(
        response.complete && response.headers['content-type']?.split(';')[0] === 'application/json',
      );
      assert(status && (path === '/api/reviews' ? [201, 409] : [200]).includes(status));
      return { status, body: JSON.parse(text) };
    } catch (error) {
      http.errors++;
      throw error;
    }
  };
}

async function service<T>(
  root: string,
  signal: AbortSignal,
  stop: 'SIGKILL' | 'SIGTERM',
  run: (send: ReturnType<typeof client>) => Promise<T>,
) {
  signal.throwIfAborted();
  const entry = fileURLToPath(new URL('../src/server/main.ts', import.meta.url));
  const child = spawn(process.execPath, ['--import', import.meta.resolve('tsx'), entry], {
    cwd: root,
    env: { PORT: '0', SLA_DATA_DIR: join(root, 'data') },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const exited = new AbortController();
  child.on('error', () => exited.abort());
  const closed = new Promise<void>((done) =>
    child.once('close', () => {
      exited.abort();
      done();
    }),
  );
  const lines = createInterface({ input: child.stdout });
  const active = AbortSignal.any([signal, exited.signal]);
  try {
    const [line] = await once(lines, 'line', {
      signal: AbortSignal.any([active, AbortSignal.timeout(30_000)]),
    });
    const match = /^SLA Review is running at http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/.exec(line);
    assert(match && Number(match[1]) <= 65535);
    const send = client(Number(match[1]), active);

    stage = 'checking HTTP health';
    const health = await send('/api/health');
    assert.deepEqual(health, { status: 200, body: { ok: true } });
    stage = 'checking storage readiness';
    const ready = await send('/api/ready');
    assert.deepEqual(ready, { status: 200, body: { ready: true } });
    const result = await run(send);

    stage = 'stopping the disposable service';
    active.throwIfAborted();
    assert(child.kill(stop));
    await once(child, 'close', { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) });
    if (stop === 'SIGKILL') assert.equal(child.signalCode, stop);
    else assert.equal(child.exitCode, 0);
    return { result, health: health.status, ready: ready.status, signal: child.signalCode };
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
    lines.close();
  }
}

async function check(signal: AbortSignal) {
  const root = await mkdtemp(join(resolve(tmpdir()), 'sla-service-'));
  try {
    stage = 'starting the disposable service';
    const before = await service(root, signal, 'SIGKILL', async (send) => {
      stage = 'reading the original report';
      const initial = checkReport(await send('/graphql', { query }));
      const sha256 = digest(initial);
      stage = 'checking concurrent GraphQL reads';
      const times: number[] = [];
      for (let batch = 0; batch < batches; batch++) {
        const reads = await Promise.all(
          Array.from({ length: concurrency }, async () => {
            const start = performance.now();
            const reply = await send('/graphql', { query });
            times.push(performance.now() - start);
            return reply;
          }),
        );
        for (const reply of reads) checkReport(reply, initial);
      }

      stage = 'checking competing review receipts';
      const teams = ['reporting', 'operations', 'quality'] as const;
      const tasks = ['exclusions', 'deadlines', 'timestamps'] as const;
      const writes = Array.from({ length: 8 }, (_, i): Submission => ({
        period: initial.summary.period,
        expectedRevision: initial.summary.revision,
        decision: 'flagged',
        note: `Review the June report, reviewer ${i + 1}.`,
        followUp: {
          team: teams[i % 3],
          task: tasks[Math.floor(i / 3)],
          dueOn: `2026-07-0${i + 1}`,
        },
      }));
      const replies = await Promise.all(writes.map((write) => send('/api/reviews', write)));
      const saved = winner(writes, replies);
      const retry = writes[replies.findIndex((r) => r.status === 409)];
      stage = 'reading back the winning review before interruption';
      checkReport(await send('/graphql', { query }), initial, saved.review);
      return { initial, sha256, saved, retry, times };
    });

    const { initial, sha256, saved, retry, times } = before.result;
    stage = 'restarting with the same storage';
    const after = await service(root, signal, 'SIGTERM', async (send) => {
      stage = 'checking the recovered report';
      checkReport(await send('/graphql', { query }), initial, saved.review);
      stage = 'retrying a stale edit after restart';
      const stale = await send('/api/reviews', retry);
      assert.deepEqual(stale, conflict);
      stage = 'checking final review history and ticket evidence';
      const final = checkReport(await send('/graphql', { query }), initial, saved.review);
      const evidenceSha256 = digest(final);
      assert.equal(evidenceSha256, sha256);
      return { staleRetry: stale.status, reviews: final.reviews.length, evidenceSha256 };
    });

    times.sort((a, b) => a - b);
    const percentile = (p: number) => +times[Math.ceil(times.length * p) - 1].toFixed(2);
    return {
      period: initial.summary.period,
      tickets: initial.tickets.length,
      http,
      health: [before.health, after.health],
      ready: [before.ready, after.ready],
      graphql: {
        scope: 'Loopback HTTP through JSON parsing, before writes',
        reads: times.length,
        concurrency,
        p50Ms: percentile(0.5),
        p95Ms: percentile(0.95),
      },
      writes: {
        created: saved.created,
        conflicts: saved.conflicts,
        winner: saved.writer,
        revision: saved.review.revision,
        followUp: saved.review.followUp,
      },
      interruption: before.signal,
      ...after.result,
    };
  } finally {
    const previous = stage;
    stage = 'removing the temporary storage';
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
    stage = previous;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) {
    console.error('Run npm run check:service with no arguments.');
    process.exitCode = 2;
  } else {
    try {
      console.log(JSON.stringify(await interruptible(check)));
    } catch (error) {
      if (error instanceof Interrupted) {
        console.error(error.message);
        process.exitCode = error.exitCode;
      } else {
        console.error(JSON.stringify({ failed: stage, http }));
        process.exitCode = 1;
      }
    }
  }
}
