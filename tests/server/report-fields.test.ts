import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '@electric-sql/pglite';
import { queryReports } from '../../src/server/api.js';
import { openDatabase } from '../../src/server/database.js';

test('a GraphQL read loads only selected report lists, once per list and transaction', async (t) => {
  const db = await openDatabase();
  t.after(() => db.close());
  const transaction = db.transaction.bind(db);
  const reads: number[] = [];
  t.mock.method(db, 'transaction', (run: (tx: Transaction) => Promise<unknown>) =>
    transaction(async (tx) => {
      const spy = t.mock.method(tx, 'query');
      const result = await run(tx);
      reads.push(spy.mock.callCount());
      return result;
    }),
  );
  for (const [tickets, reviews] of [
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ]) {
    const response = await queryReports(db, {
      query: `query Read($tickets: Boolean!, $reviews: Boolean!) {
        report(period: "2026-06") {
          summary { revision }
          ...Details
          tickets @include(if: $tickets) { id }
        }
        periods { revision }
        quarters { total }
      }
      fragment Details on Report {
        tickets @include(if: $tickets) { cancelled }
        reviews @include(if: $reviews) { revision }
      }`,
      variables: { tickets, reviews },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(reads.splice(0), [1 + Number(tickets) + Number(reviews)]);
  }
});
