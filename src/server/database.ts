import { PGlite } from '@electric-sql/pglite';
import { isPeriod } from './submission.js';
import type { Quarter, Report, Review, Submission, Summary, Ticket } from '../shared/contract.js';
import { resolveFollowUp } from '../shared/followUp.js';
import { quarterSchema } from './quarters.js';
export const schema = `
  CREATE TABLE IF NOT EXISTS tickets (
    id text PRIMARY KEY,
    opened_at timestamptz NOT NULL,
    closed_at timestamptz NOT NULL CHECK (closed_at >= opened_at),
    limit_minutes integer NOT NULL CHECK (limit_minutes > 0),
    cancelled boolean NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reviews (
    period text NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    decision text NOT NULL CHECK (decision IN ('acknowledged', 'flagged')),
    note text NOT NULL CHECK (char_length(note) BETWEEN 3 AND 500),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (period, revision)
  );

  CREATE TABLE IF NOT EXISTS review_followups (
    period text NOT NULL,
    revision integer NOT NULL,
    team text NOT NULL CHECK (team IN ('reporting', 'operations', 'quality')),
    task text NOT NULL CHECK (task IN ('exclusions', 'deadlines', 'timestamps')),
    due_on date NOT NULL CHECK (due_on BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'),
    PRIMARY KEY (period, revision),
    FOREIGN KEY (period, revision) REFERENCES reviews (period, revision)
  );

  CREATE OR REPLACE VIEW outcomes AS
  SELECT id, opened_at, closed_at, limit_minutes,
         to_char(closed_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM') AS period,
         extract(epoch FROM closed_at - opened_at) / 60 AS elapsed_minutes,
         CASE
           WHEN cancelled THEN 'cancelled'
           WHEN closed_at - opened_at <= limit_minutes * interval '1 minute' THEN 'on_time'
           ELSE 'late'
         END AS outcome, cancelled
  FROM tickets;

  CREATE OR REPLACE VIEW summaries AS
  WITH counts AS (
    SELECT date_trunc('month', closed_at AT TIME ZONE 'Asia/Riyadh') AS month,
           count(*)::int AS total,
           (count(*) FILTER (WHERE outcome = 'on_time'))::int AS on_time,
           (count(*) FILTER (WHERE NOT cancelled))::int AS eligible,
           90 AS target
    FROM outcomes
    GROUP BY month
  ), months AS (
    SELECT to_char(month, 'YYYY-MM') AS period, * FROM counts
  )
  SELECT period, total, on_time AS "onTime", eligible - on_time AS late,
         total - eligible AS cancelled, eligible,
         target AS "targetPct",
         CASE WHEN eligible > 0 THEN round(100.0 * on_time / total, 1)::float8 END AS "reportedPct",
         round(100.0 * on_time / nullif(eligible, 0), 1)::float8 AS "adjustedPct",
         (100::bigint * on_time >= target::bigint * nullif(eligible, 0)) AS "meetsTarget",
         coalesce((SELECT max(revision) FROM reviews WHERE period = months.period), 0) AS revision
  FROM months;

  CREATE INDEX IF NOT EXISTS tickets_closed_at ON tickets (closed_at);
`;

// The first closure in each period is midnight in Riyadh. Spread cancellations
// and missed deadlines across the month so adjacent rows include different cases.
export const sample = `
  WITH months(month, total, on_time, late) AS (
    VALUES (DATE '2026-06-01', 100, 85, 7),
           (DATE '2026-05-01',  40, 30, 6),
           (DATE '2026-04-01',   8,  0, 0)
  ), slots AS (
    SELECT 'T-' || to_char(month, 'YYMM') || '-' || lpad(n::text, 3, '0') AS id,
           (month::timestamp AT TIME ZONE 'Asia/Riyadh')
             + ((n - 1) * 720 / total) * interval '1 hour' AS closed_at,
           ((n - 1) * 17) % total AS slot, on_time, late
    FROM months CROSS JOIN LATERAL generate_series(1, total) AS n
  ), durations AS (
    SELECT id, closed_at, slot >= on_time + late AS cancelled,
           CASE
             WHEN slot >= on_time + late THEN CASE WHEN slot % 2 = 0 THEN 8 ELSE 95 END
             WHEN slot = 0 THEN 60
             WHEN slot < on_time THEN 10 + slot % 50
             ELSE 61 + (slot - on_time) * 5
           END AS minutes
    FROM slots
  )
  INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
  SELECT id, closed_at - minutes * interval '1 minute', closed_at, 60, cancelled
  FROM durations
  ON CONFLICT (id) DO NOTHING;
`;

export async function openDatabase(dataDir?: string, { seed = true } = {}) {
  const db = new PGlite(dataDir);
  try {
    await db.transaction(async (tx) => {
      await tx.exec(schema);
      await tx.exec(quarterSchema);
      if (seed) await tx.exec(sample);
    });
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

// A JavaScript Date drops the last three digits. Split the UTC epoch using
// floor division so pre-1970 instants also get a positive submillisecond part.
function ticketTime(epochMicros: string) {
  const micros = BigInt(epochMicros);
  const remainder = ((micros % 1000n) + 1000n) % 1000n;
  const iso = new Date(Number((micros - remainder) / 1000n)).toISOString();
  return remainder ? iso.slice(0, -1) + String(remainder).padStart(3, '0') + 'Z' : iso;
}

type ReviewRow = Omit<Review, 'createdAt'> & { createdAt: Date };

function serializeReview(row: ReviewRow): Review {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

async function recentReviews(tx: Transaction, period: string, limit: number) {
  const { rows } = await tx.query<ReviewRow>(
    `SELECT revision, decision, note, created_at AS "createdAt",
            CASE WHEN team IS NOT NULL THEN json_build_object(
              'team', team, 'task', task, 'dueOn', to_char(due_on, 'YYYY-MM-DD')
            ) END AS "followUp"
     FROM reviews LEFT JOIN review_followups USING (period, revision)
     WHERE period = $1 ORDER BY revision DESC LIMIT $2`,
    [period, limit],
  );
  return rows.map(serializeReview);
}

// Use the same indexable Riyadh window for ticket reads and review eligibility.
export const closedInMonth = `
  closed_at >= (($1 || '-01')::timestamp AT TIME ZONE 'Asia/Riyadh')
  AND closed_at < ((($1 || '-01')::timestamp + interval '1 month') AT TIME ZONE 'Asia/Riyadh')`;

async function monthlyTickets(tx: Transaction, period: string) {
  const { rows } = await tx.query<Ticket>(
    `SELECT id, (extract(epoch FROM opened_at) * 1000000)::bigint::text AS "openedAt",
            (extract(epoch FROM closed_at) * 1000000)::bigint::text AS "closedAt",
            limit_minutes AS "limitMinutes", elapsed_minutes::float8 AS "elapsedMinutes", cancelled, outcome
     FROM outcomes WHERE ${closedInMonth}
     ORDER BY closed_at, id COLLATE "C"`,
    [period],
  );
  return rows.map((row) => ({
    ...row,
    openedAt: ticketTime(row.openedAt),
    closedAt: ticketTime(row.closedAt),
  }));
}

// A report read needs the same monthly counts in three places. Share one
// in-flight query inside this read transaction, never between HTTP requests.
export function queries(tx: Transaction) {
  async function load() {
    const { rows } = await tx.query<Quarter & { months: Summary[] }>(
      'SELECT * FROM quarter_totals ORDER BY quarter DESC',
    );
    const periods: Summary[] = [];
    const quarters = rows.map(({ months, ...quarter }) => {
      periods.push(...months);
      return quarter;
    });
    return { periods, quarters };
  }
  let request: ReturnType<typeof load> | undefined;
  const aggregates = () => (request ??= load());

  // GraphQL invokes only the selected list fields, still inside this transaction.
  async function reportFields({ period }: { period: string }) {
    if (!isPeriod(period)) return null;
    const summary = (await aggregates()).periods.find((row) => row.period === period);
    if (!summary) return null;
    return {
      summary,
      tickets: () => monthlyTickets(tx, period),
      reviews: () => recentReviews(tx, period, 20),
    };
  }

  return {
    async periods(): Promise<Summary[]> {
      return (await aggregates()).periods;
    },

    async quarters(): Promise<Quarter[]> {
      return (await aggregates()).quarters;
    },

    reportFields,

    async report(input: { period: string }): Promise<Report | null> {
      const fields = await reportFields(input);
      if (!fields) return null;
      return {
        summary: fields.summary,
        tickets: await fields.tickets(),
        reviews: await fields.reviews(),
      };
    },
  };
}

// An eligible ticket settles the question. Only when none exists do we
// distinguish a cancelled-only month from a missing month.
const reviewState = `
  SELECT coalesce((SELECT max(revision) FROM reviews WHERE period = $1), 0) AS revision,
         CASE WHEN EXISTS (SELECT 1 FROM tickets WHERE ${closedInMonth} AND NOT cancelled) THEN true
              WHEN EXISTS (SELECT 1 FROM tickets WHERE ${closedInMonth}) THEN false
         END AS eligible`;

export async function submit(
  db: Store,
  input: Submission,
): Promise<Review | 'unknown-period' | 'ineligible' | 'conflict' | 'invalid-follow-up'> {
  const { period, expectedRevision, decision, note } = input;
  // PostgreSQL has no year zero. Preserve the unknown-period response.
  if (!isPeriod(period) || period.startsWith('0000-')) return 'unknown-period';
  return db.transaction(async (tx) => {
    const {
      rows: [state],
    } = await tx.query<{ revision: number; eligible: boolean | null }>(reviewState, [period]);
    if (state.eligible === null) return 'unknown-period';
    if (state.revision !== expectedRevision) return 'conflict';
    if (!state.eligible) return 'ineligible';
    const [latest] = await recentReviews(tx, period, 1);
    if ((latest?.revision ?? 0) !== expectedRevision) return 'conflict';
    const followUp = resolveFollowUp(latest, input);
    if (followUp === 'invalid') return 'invalid-follow-up';

    // Only the writer that wins this revision can append its assignment.
    const {
      rows: [review],
    } = await tx.query<ReviewRow>(
      `INSERT INTO reviews (period, revision, decision, note)
       SELECT $1, revision + 1, $3, $4 FROM (${reviewState}) AS state
       WHERE revision = $2 AND eligible
       ON CONFLICT (period, revision) DO NOTHING
       RETURNING revision, decision, note, created_at AS "createdAt"`,
      [period, expectedRevision, decision, note],
    );
    if (!review) return 'conflict';
    if (!followUp) return serializeReview(review);
    await tx.query(
      `INSERT INTO review_followups (period, revision, team, task, due_on)
       VALUES ($1, $2, $3, $4, $5)`,
      [period, review.revision, followUp.team, followUp.task, followUp.dueOn],
    );
    return { ...serializeReview(review), followUp };
  });
}

// The handlers only need parameterized queries on one transaction at a time.
export interface Transaction {
  query<Row extends object>(sql: string, values?: unknown[]): Promise<{ rows: Row[] }>;
}

export interface Store {
  transaction<T>(run: (tx: Transaction) => Promise<T>): Promise<T>;
}
