import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { Collection, Db } from 'mongodb';
import { readSource } from '../../../scripts/audit.mjs';
import { compareBytes } from '../../../scripts/compare.mjs';
import {
  augustStart,
  julyControls,
  julyStart,
  sampleClosure,
} from '../../../scripts/july-fixture.js';
import { reconcile } from '../../../scripts/reconcile.js';
import { jsonText } from '../../../src/client/evidence.js';
import { closureQuery, readClosures, type SourceTicket } from './reader.js';

const from = new Date(julyStart);
const until = new Date(augustStart);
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
  const documents = julyControls().map(asDocument);
  for (let month = 1; month <= 8; month++) {
    for (let n = 1; n <= 500; n++) {
      documents.push(
        asDocument(
          sampleClosure(
            `T-250${month}-${String(n).padStart(3, '0')}`,
            Date.UTC(2025, month - 1, 1, 0, n),
          ),
        ),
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
