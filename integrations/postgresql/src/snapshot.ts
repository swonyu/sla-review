import type { Client } from 'pg';
import { isPeriod } from '../../../src/server/submission.js';
import type { Ticket } from '../../../src/shared/contract.js';
import { store } from './store.js';

export type ExportRow = Pick<Ticket, 'id' | 'limitMinutes' | 'cancelled' | 'outcome'> & {
  openedAtMicros: string;
  closedAtMicros: string;
};

// Keep PostgreSQL precision through the driver. JavaScript Date truncates to milliseconds.
export const monthlyRows = `
  SELECT id, (extract(epoch FROM opened_at) * 1000000)::bigint::text AS "openedAtMicros",
             (extract(epoch FROM closed_at) * 1000000)::bigint::text AS "closedAtMicros",
             limit_minutes AS "limitMinutes", cancelled, outcome
  FROM outcomes
  WHERE closed_at >= (($1 || '-01')::timestamp AT TIME ZONE 'Asia/Riyadh')
    AND closed_at < ((($1 || '-01')::timestamp + interval '1 month') AT TIME ZONE 'Asia/Riyadh')
  ORDER BY closed_at, id COLLATE "C"`;

const exporting = new WeakSet<Client>();

// Reserve a dedicated client until this settles. It must have no pending or concurrent
// queries. Transaction status only reflects the last completed server response.
export async function exportMonth(
  client: Client,
  period: string,
  write: (rows: readonly ExportRow[]) => Promise<void>,
  signal: AbortSignal,
) {
  if (!isPeriod(period) || period.startsWith('0000-')) throw new RangeError('Invalid month');
  signal.throwIfAborted();
  if (exporting.has(client)) throw new Error('This connection is already exporting');
  if (client.getTransactionStatus() !== 'I') throw new Error('Export needs an idle connection');

  exporting.add(client);
  try {
    const db = store(client, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.transaction(async (tx) => {
      signal.throwIfAborted();
      // A non-holdable cursor closes on either commit or rollback.
      await tx.query(`DECLARE tickets_export NO SCROLL CURSOR FOR ${monthlyRows}`, [period]);
      for (;;) {
        signal.throwIfAborted();
        const { rows } = await tx.query<ExportRow>('FETCH FORWARD 256 FROM tickets_export');
        signal.throwIfAborted();
        if (!rows.length) return;
        await write(rows);
      }
    });
  } finally {
    exporting.delete(client);
  }
}
