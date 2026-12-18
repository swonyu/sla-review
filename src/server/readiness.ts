import type { Transaction } from './database.js';

const timeoutMs = 1000;

// Empty tables are valid. LIMIT 0 checks the named inputs for review eligibility
// and the aggregate view without reading tickets twice or computing every month.
const probe = `
  SELECT EXISTS (SELECT id, opened_at, closed_at, limit_minutes, elapsed_minutes, cancelled, outcome
                 FROM outcomes) AS tickets,
         EXISTS (SELECT period, revision, decision, note, created_at FROM reviews) AS reviews,
         EXISTS (SELECT period, revision, team, task, due_on FROM review_followups) AS followups,
         EXISTS (SELECT closed_at, cancelled FROM tickets LIMIT 0) AS eligibility,
         EXISTS (SELECT quarter, months FROM quarter_totals LIMIT 0) AS quarters`;

export function createReadinessCheck(db: Transaction) {
  let pending: Promise<boolean> | undefined;

  return () => {
    if (pending) return pending;

    const deadline = performance.now() + timeoutMs;
    let timer: NodeJS.Timeout;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(resolve, timeoutMs, false);
    });
    const read = Promise.resolve()
      .then(() => db.query(probe))
      .then(({ rows }) => rows.length === 1 && performance.now() < deadline)
      .catch(() => false)
      .finally(() => {
        // A timeout cannot cancel a queued database read. Share the failure until that read settles.
        clearTimeout(timer);
        pending = undefined;
      });
    pending = Promise.race([read, timeout]);
    return pending;
  };
}
