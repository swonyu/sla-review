import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { Collection, Db } from 'mongodb';
import { readSource } from '../../../scripts/audit.mjs';
import { compareBytes } from '../../../scripts/compare.mjs';
import { reconcile } from '../../../scripts/reconcile.js';
import { jsonText } from '../../../src/client/evidence.js';
import { closureQuery, readClosures, type SourceTicket } from './reader.js';

// Match July 2026 in Riyadh. Both bounds refer to local midnight.
const from = new Date('2026-07-01T00:00:00+03:00');
const until = new Date('2026-08-01T00:00:00+03:00');
const sample = (name: string) => readFile(new URL('../../../examples/' + name, import.meta.url));

function asDocument(row: SourceTicket) {
  return {
    ticketId: row.id,
    times: { openedAt: new Date(row.openedAt), closedAt: new Date(row.closedAt) },
    policy: { limitMinutes: row.limitMinutes },
    status: row.cancelled ? 'cancelled' : 'resolved',
    internalNote: 'Synthetic note excluded from the report',
  };
}

function controls() {
  // Adjacent closures catch both a one-millisecond error and an inclusive upper bound.
  function row(id: string, when: number) {
    return asDocument({
      id,
      openedAt: new Date(when - 60000).toISOString(),
      closedAt: new Date(when).toISOString(),
      limitMinutes: 60,
      cancelled: false,
    });
  }
  const documents = [row('T-2606-999', from.getTime() - 1), row('T-2608-001', until.getTime())];
  for (let month = 1; month <= 8; month++) {
    for (let n = 1; n <= 500; n++) {
      documents.push(
        row(`T-250${month}-${String(n).padStart(3, '0')}`, Date.UTC(2025, month - 1, 1, 0, n)),
      );
    }
  }
  return documents;
}

async function explain(collection: Collection) {
  const { filter, options } = closureQuery(from, until);
  const { executionStats: stats } = await collection
    .find(filter, options)
    .explain('executionStats');
  return {
    examined: Number(stats.totalDocsExamined),
    keys: Number(stats.totalKeysExamined),
    returned: Number(stats.nReturned),
  };
}

export async function replayJuly(db: Db) {
  const source = await sample('july.json');
  const { tickets } = readSource(source);
  // A date range would silently skip documents with missing or string closing times.
  // Validate that field on the way in, then validate the projected rows in readClosures.
  const collection = await db.createCollection('closures', {
    validator: {
      $jsonSchema: {
        bsonType: 'object',
        required: ['times'],
        properties: {
          times: {
            bsonType: 'object',
            required: ['closedAt'],
            properties: { closedAt: { bsonType: 'date' } },
          },
        },
      },
    },
  });
  await collection.insertMany([...controls(), ...tickets.map(asDocument)]);

  const before = await explain(collection);
  const scanned = await readClosures(collection, from, until);
  await collection.createIndex({ 'times.closedAt': 1, ticketId: 1 });
  const after = await explain(collection);
  const indexed = await readClosures(collection, from, until);
  assert.deepEqual(indexed, scanned);

  // The same SQL and independent checks used by the app judge the imported records.
  const report = await reconcile(indexed);
  const bytes = Buffer.from(jsonText(report));
  const comparison = compareBytes(source, bytes);
  assert.equal(comparison.status, 'match');
  assert.equal(bytes.equals(await sample('july-report.json')), true);
  return { before, after, bytes, summary: report.summary };
}
