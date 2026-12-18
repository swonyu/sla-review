import assert from 'node:assert/strict';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from '../../src/server/app.js';
import { openDatabase } from '../../src/server/database.js';
import { createReadinessCheck } from '../../src/server/readiness.js';

async function start(t: TestContext) {
  const app = await createApp();
  t.after(app.close);
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const address = app.server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  async function ready(expected: boolean) {
    const response = await fetch(base + '/api/ready', { signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, expected ? 200 : 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { ready: expected });
  }

  // Observe the real connection without adding a test hook to the app.
  const query = t.mock.method(PGlite.prototype, 'query');
  await ready(true);
  assert.equal(query.mock.callCount(), 1);
  const db = query.mock.calls[0].this;
  assert.ok(db instanceof PGlite);
  query.mock.resetCalls();
  return { base, ready, db, query };
}

test('readiness requires a local GET before any database work', async (t) => {
  const { base, query } = await start(t);
  const url = base + '/api/ready';
  const post = await fetch(url, { method: 'POST', headers: { Origin: base } });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET');
  const foreign = await fetch(url, { headers: { Origin: 'https://example.invalid' } });
  assert.equal(foreign.status, 403);
  assert.equal(query.mock.callCount(), 0);
});

test('a missing report relation returns only the failure flag and recovers after repair', async (t) => {
  const { db, ready } = await start(t);
  for (const [kind, name] of [
    ['VIEW', 'outcomes'],
    ['VIEW', 'quarter_totals'],
    ['TABLE', 'tickets'],
    ['TABLE', 'reviews'],
    ['TABLE', 'review_followups'],
  ]) {
    await db.exec(`ALTER ${kind} ${name} RENAME TO unavailable`);
    await ready(false);
    await db.exec(`ALTER ${kind} unavailable RENAME TO ${name}`);
    await ready(true);
  }
});

test('a queued read times out once, leaves health live and needs a fresh successful read', async (t) => {
  const { base, db, ready, query } = await start(t);
  await db.transaction(async () => {
    await Promise.all([ready(false), ready(false)]);
    await ready(false);
    const health = await fetch(base + '/api/health', { signal: AbortSignal.timeout(5000) });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
    assert.equal(query.mock.callCount(), 1);
  });
  await query.mock.calls[0].result;
  await ready(true);
  assert.equal(query.mock.callCount(), 2);
});

test('a read finishing at the deadline fails even if the timer has not run yet', async (t) => {
  const db = await openDatabase(undefined, { seed: false });
  t.after(() => db.close());
  const ready = createReadinessCheck(db);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const pending = ready();
  now += 1000;
  assert.equal(await pending, false);
  assert.equal(await ready(), true);
});
