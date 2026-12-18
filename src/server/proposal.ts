import { closedInMonth, type Store } from './database.js';
import { isPeriod, isRecord } from './submission.js';
import { isPolicy } from '../shared/policy.js';

// One snapshot, two calculations. The report selects by closing month.
// Only the new deadline depends on when a ticket opened.
const proposalSql = `
  WITH selection AS (
    SELECT id, closed_at, closed_at - opened_at AS duration, limit_minutes, outcome, cancelled,
           $2::int IS NOT NULL AND NOT cancelled AND
             ($3::date IS NULL OR opened_at >= ($3::date::timestamp AT TIME ZONE 'Asia/Riyadh')) AS affected
    FROM outcomes WHERE ${closedInMonth}
  ), simulated AS (
    SELECT *, CASE
      WHEN cancelled THEN CASE WHEN $4::boolean THEN 'counted_cancelled' ELSE 'cancelled' END
      WHEN duration <= (CASE WHEN affected THEN $2 ELSE limit_minutes END) * interval '1 minute'
        THEN 'on_time'
      ELSE 'late'
    END AS proposed
    FROM selection
  ), totals AS (
    SELECT count(*)::int AS total,
           (count(*) FILTER (WHERE NOT cancelled))::int AS "originalEligible",
           (count(*) FILTER (WHERE outcome = 'on_time'))::int AS "originalOnTime",
           (count(*) FILTER (WHERE proposed <> 'cancelled'))::int AS eligible,
           (count(*) FILTER (WHERE proposed = 'on_time'))::int AS "onTime",
           (count(*) FILTER (WHERE affected))::int AS affected,
           (count(*) FILTER (WHERE $3::date IS NOT NULL AND NOT cancelled AND NOT affected))::int AS preserved,
           coalesce(json_agg(id ORDER BY closed_at, id COLLATE "C")
             FILTER (WHERE proposed <> outcome), '[]') AS "changedIds"
    FROM simulated
  )
  SELECT *, round(100.0 * "onTime" / nullif(eligible, 0), 1)::float8 AS rate,
         100::bigint * "onTime" >= $5::bigint * nullif(eligible, 0) AS "meetsTarget"
  FROM totals WHERE total > 0`;

export async function checkProposal(db: Store, input: unknown) {
  if (
    !isRecord(input) ||
    Object.keys(input).length !== 2 ||
    !isPeriod(input.period) ||
    input.period.startsWith('0000') ||
    !isPolicy(input.policy, input.period) ||
    Object.keys(input.policy).length !== (input.policy.effectiveOn === undefined ? 3 : 4)
  ) {
    return { status: 400, body: { error: 'Invalid month or policy.' } };
  }
  const { period, policy } = input;
  const { limitMinutes, effectiveOn, countCancelled, targetPct } = policy;
  const { rows } = await db.transaction((tx) =>
    tx.query(proposalSql, [period, limitMinutes, effectiveOn ?? null, countCancelled, targetPct]),
  );
  if (!rows.length) return { status: 404, body: { error: 'No report for this month.' } };
  return { status: 200, body: { period, policy, ...rows[0] } };
}
