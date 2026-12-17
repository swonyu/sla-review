import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mock } from 'node:test';
import type { Client } from 'pg';
import { exportMonth, monthlyRows, type ExportRow } from '../src/snapshot.js';

const july = '2026-07';
const original = '2026-07-31 23:59:59.999999+03';
const corrected = '2026-07-01 00:00:00.000001+03';
type Write = (rows: readonly ExportRow[]) => Promise<void>;
type Read = (write: Write) => Promise<void>;

// Insert ties in reverse ID order, including the three tickets straddling the first page.
const fixture = `
  INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
  SELECT 'J-' || lpad(n::text, 5, '0'), '2026-07-01 00:00+03',
         CASE WHEN n = 90000 THEN $1::timestamptz
              ELSE '2026-07-01 00:00+03'::timestamptz + ((n - 1) / 3) * interval '1 minute' END,
         CASE WHEN n % 4 = 1 THEN 45 ELSE 60 END, n % 17 = 0
  FROM generate_series(90000, 1, -1) n`;

// Check each field independently of the SQL used by both readers.
const start = BigInt(Date.parse('2026-07-01T00:00:00+03:00')) * 1000n;
const end = BigInt(Date.parse('2026-08-01T00:00:00+03:00')) * 1000n;
const minute = 60_000_000n;

function expectedRow(n: number, moved: boolean): ExportRow {
  let closed = start + BigInt(Math.floor((n - 1) / 3)) * minute;
  if (n === 90000) closed = moved ? start + 1n : end - 1n;
  const cancelled = n % 17 === 0;
  const limitMinutes = n % 4 === 1 ? 45 : 60;
  const late = closed - start > BigInt(limitMinutes) * minute;
  return {
    id: 'J-' + String(n).padStart(5, '0'),
    openedAtMicros: String(start),
    closedAtMicros: String(closed),
    limitMinutes,
    cancelled,
    outcome: cancelled ? 'cancelled' : late ? 'late' : 'on_time',
  };
}

async function digest(
  read: Read,
  order: 'original' | 'skipped' | 'corrected',
  afterFirst?: () => Promise<void>,
) {
  const hash = createHash('sha256');
  let count = 0;
  await read(async (rows) => {
    for (const row of rows) {
      let n = ++count;
      if (order === 'skipped' && count > 256) n = count - 1;
      if (order === 'corrected' && count > 3) n = count === 4 ? 90000 : count - 1;
      assert.deepEqual(row, expectedRow(n, order === 'corrected'));
      hash.update(JSON.stringify(row) + '\n');
    }
    if (count === rows.length) {
      assert.equal(count, 256);
      await afterFirst?.();
    }
  });
  assert.equal(count, 90000);
  return hash.digest('hex');
}

const unexpected = () => assert.fail('Unexpected page');

async function checkStartup(reader: Client, signal: AbortSignal) {
  for (const period of ['0000-01', '2026-13']) {
    await assert.rejects(exportMonth(reader, period, unexpected, signal), RangeError);
  }
  // The second call starts while the first BEGIN is in flight.
  await Promise.all([
    exportMonth(reader, '2027-01', unexpected, signal),
    assert.rejects(exportMonth(reader, july, unexpected, signal), /already exporting/),
  ]);
  const stop = new AbortController();
  const spy = mock.method(reader, 'query');
  try {
    const pending = exportMonth(reader, july, unexpected, stop.signal);
    stop.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    const statements = spy.mock.calls.map((call) => String(call.arguments[0]).split(' ')[0]);
    assert.deepEqual(statements, ['BEGIN', 'ROLLBACK']);
  } finally {
    spy.mock.restore();
  }
  await reader.query('BEGIN');
  await assert.rejects(exportMonth(reader, july, unexpected, signal), /idle connection/);
  assert.equal(reader.getTransactionStatus(), 'T');
  await reader.query('ROLLBACK');
}

async function checkFailure(reader: Client, signal: AbortSignal) {
  const failure = new Error('Output failed');
  let pages = 0;
  const fail = async () => {
    if (++pages === 1) return;
    // A regular SET would survive a commit. Rollback must undo it.
    await reader.query("SET TIME ZONE 'UTC'");
    throw failure;
  };
  await reader.query("SET TIME ZONE 'America/New_York'");
  await assert.rejects(exportMonth(reader, july, fail, signal), failure);
  assert.equal(pages, 2);
  assert.equal(reader.getTransactionStatus(), 'I');
  assert.deepEqual((await reader.query('SHOW TIME ZONE')).rows, [{ TimeZone: 'America/New_York' }]);

  const stop = new AbortController();
  const cancelled = AbortSignal.any([signal, stop.signal]);
  await assert.rejects(
    exportMonth(reader, july, async () => stop.abort(), cancelled),
    { name: 'AbortError' },
  );
  assert.equal(reader.getTransactionStatus(), 'I');
  assert.deepEqual((await reader.query('SELECT name FROM pg_cursors')).rows, []);
}

export async function checkExport(reader: Client, writer: Client, signal: AbortSignal) {
  await writer.query(fixture, [original]);
  await writer.query(`
    INSERT INTO tickets VALUES
      ('before', '2026-06-30 23:00+03', '2026-06-30 23:59:59.999999+03', 60, false),
      ('after', '2026-07-31 23:00+03', '2026-08-01 00:00+03', 60, false);
    ANALYZE tickets`);
  const move = async (time: string) => {
    const result = await writer.query("UPDATE tickets SET closed_at = $1 WHERE id = 'J-90000'", [
      time,
    ]);
    assert.equal(result.rowCount, 1);
  };
  const correct = () => move(corrected);
  const offset: Read = async (write) => {
    // Reproduce the same first page. Take larger bounded pages for the rest of the control.
    for (let skip = 0; ;) {
      signal.throwIfAborted();
      const { rows } = await reader.query<ExportRow>(`${monthlyRows} OFFSET $2 LIMIT $3`, [
        july,
        skip,
        skip ? 4096 : 256,
      ]);
      if (!rows.length) return;
      await write(rows);
      skip += rows.length;
    }
  };
  const cursor: Read = async (write) => {
    let pages = 0;
    const consume: Write = async (rows) => {
      if (++pages === 1) {
        const { rows: settings } = await reader.query(`
          SELECT current_setting('transaction_isolation') AS isolation,
                 current_setting('transaction_read_only') AS readonly,
                 is_scrollable, is_holdable
          FROM pg_cursors WHERE name = 'tickets_export'`);
        assert.deepEqual(settings, [
          {
            isolation: 'repeatable read',
            readonly: 'on',
            is_scrollable: false,
            is_holdable: false,
          },
        ]);
      }
      assert.equal(rows.length, pages === 352 ? 144 : 256);
      await write(rows);
    };
    await exportMonth(reader, july, consume, signal);
    assert.equal(pages, 352);
  };

  const before = await digest(offset, 'original');
  const skipped = await digest(offset, 'skipped', correct);
  assert.notEqual(skipped, before);
  console.log('OFFSET returned 90,000 rows. J-00256 appeared twice and J-90000 was missing.');

  await move(original);
  await checkStartup(reader, signal);
  await checkFailure(reader, signal);
  assert.equal(await digest(cursor, 'original', correct), before);
  const after = await digest(offset, 'corrected');
  assert.notEqual(after, before);
  assert.equal(await digest(cursor, 'corrected'), after);
  console.log('Cursor matched all 90,000 rows in 352 pages. The next export saw J-90000 on time.');
}
