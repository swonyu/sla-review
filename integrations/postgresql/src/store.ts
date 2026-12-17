import type { Client } from 'pg';
import type { Store, Transaction } from '../../../src/server/database.js';

type Begin = 'BEGIN' | 'BEGIN READ ONLY' | 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY';

// One connected client per request. The hook can pause a real SQL result
// before GraphQL or the review handler issues its next statement.
export function store(
  client: Client,
  begin: Begin = 'BEGIN',
  after?: (sql: string) => Promise<void>,
): Store {
  return {
    async transaction(run) {
      const tx: Transaction = {
        async query<Row extends object>(sql: string, values?: unknown[]) {
          const result = await client.query<Row>(sql, values);
          await after?.(sql);
          return result;
        },
      };
      await client.query(begin);
      try {
        const result = await run(tx);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    },
  };
}
