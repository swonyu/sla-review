import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replayJuly } from '../src/july.js';
import { closureQuery, readClosures } from '../src/reader.js';
import { withTemporaryServer } from '../src/temporary.js';

test('real MongoDB to PostgreSQL replay', { timeout: 60000 }, async (t) => {
  await withTemporaryServer(async (db, signal) => {
    signal.throwIfAborted();
    await t.test('index reduces documents examined without changing the July file', async () => {
      const { before, after, summary } = await replayJuly(db);
      assert.deepEqual(before, { examined: 4013, keys: 0, returned: 11 });
      assert.equal(after.returned, before.returned);
      assert.equal(after.examined, after.returned);
      assert(after.keys >= after.returned);
      assert.equal(summary.eligible, 10);
      assert.equal(summary.onTime, 9);
      assert.equal(summary.cancelled, 1);
      assert.equal(summary.meetsTarget, true);
    });

    signal.throwIfAborted();
    await t.test('the source refuses records a date range would silently skip', async () => {
      const c = db.collection('closures');
      for (const doc of [
        {},
        { times: {} },
        { times: { closedAt: '2026-07-01T00:00:00+03:00' } },
        { times: { closedAt: [new Date()] } },
      ]) {
        await assert.rejects(c.insertOne(doc), { code: 121 });
      }
      assert.equal(await c.countDocuments(), 4013);
    });

    const start = new Date('2026-01-01T00:00:00+03:00');
    const end = new Date('2026-02-01T00:00:00+03:00');
    function row(ticketId: string, time: number) {
      return {
        ticketId,
        times: { openedAt: new Date(time - 120000), closedAt: new Date(time), extra: 'excluded' },
        policy: { limitMinutes: 2, extra: 'excluded' },
        status: 'resolved',
        extra: 'excluded',
      };
    }

    signal.throwIfAborted();
    await t.test(
      'both midnight edges, deterministic ties and projection on the server',
      async () => {
        const c = db.collection('boundaries');
        await c.insertMany([
          row('T-2602-001', +end),
          row('T-2601-003', +end - 1),
          row('T-2601-002', +start),
          row('T-2512-999', +start - 1),
          row('T-2601-001', +start),
        ]);
        const { filter, options } = closureQuery(start, end);
        const projection = await c.find(filter, options).toArray();
        assert.equal(projection.length, 3);
        for (const doc of projection) {
          assert.deepEqual(Object.keys(doc).sort(), ['policy', 'status', 'ticketId', 'times']);
          assert.deepEqual(Object.keys(doc.times).sort(), ['closedAt', 'openedAt']);
          assert.deepEqual(Object.keys(doc.policy), ['limitMinutes']);
        }
        const closed = await readClosures(c, start, end);
        assert.deepEqual(
          closed.map((row) => row.id),
          ['T-2601-001', 'T-2601-002', 'T-2601-003'],
        );
        assert.equal(closed[2].closedAt, new Date(+end - 1).toISOString());
        assert.equal(await c.countDocuments(), 5);
      },
    );

    signal.throwIfAborted();
    await t.test('invalid and duplicate rows stop the whole import', async () => {
      const c = db.collection('invalid');
      const good = row('T-2601-001', +start);
      await c.insertMany([good, { ...row('T-2601-002', +start), status: 'unknown' }]);
      await assert.rejects(readClosures(c, start, end), /invalid or duplicate/);
      await c.updateOne(
        { status: 'unknown' },
        { $set: { status: 'cancelled', ticketId: good.ticketId } },
      );
      await assert.rejects(readClosures(c, start, end), /invalid or duplicate/);
    });

    signal.throwIfAborted();
    await t.test('a 1001st match cannot disappear behind the query limit', async () => {
      const c = db.collection('overflow');
      await c.insertMany(
        Array.from({ length: 1000 }, (_, index) =>
          row(`T-2601-${String(index).padStart(3, '0')}`, +start + index),
        ),
      );
      assert.equal((await readClosures(c, start, end)).length, 1000);
      await c.insertOne(row('T-2601-999', +start + 1000));
      await assert.rejects(readClosures(c, start, end), /1 to 1000/);
    });
  });
});
