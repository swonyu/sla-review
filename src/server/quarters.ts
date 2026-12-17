// summaries has one row per observed Riyadh month, including cancellations-only months.
export const quarterSchema = `
  CREATE OR REPLACE VIEW quarter_totals AS
  WITH totals AS (
    SELECT to_char((period || '-01')::date, 'YYYY-"Q"Q') AS quarter,
           array_agg(period ORDER BY period) AS periods,
           json_agg(month_row ORDER BY period DESC) AS months,
           sum(total)::int AS total, sum("onTime")::int AS on_time,
           sum(late)::int AS late, sum(cancelled)::int AS cancelled, sum(eligible)::int AS eligible,
           CASE WHEN count("targetPct") = 3 AND min("targetPct") = max("targetPct")
                     AND min("targetPct") BETWEEN 1 AND 100 THEN min("targetPct") END AS target
    FROM summaries AS month_row
    GROUP BY 1
  ), gaps AS (
    SELECT *, CASE WHEN target IS NOT NULL AND eligible > 0
                   THEN greatest(target::bigint * eligible - 100::bigint * on_time, 0) END AS gap
    FROM totals
  ), scenarios AS (
    -- A reclassified ticket closes 100 units of the gap. A new closure also
    -- increases the denominator, so it closes only 100 - target units.
    SELECT *, ceil(gap::numeric / 100)::int AS recovered,
           CASE WHEN gap = 0 THEN 0
                ELSE ceil(gap::numeric / nullif(100 - target, 0))::int END AS additional
    FROM gaps
  )
  SELECT quarter, periods, total, on_time AS "onTime", late, cancelled, eligible,
         CASE WHEN cardinality(periods) = 3
              THEN round(100.0 * on_time / nullif(eligible, 0), 1)::float8 END AS "adjustedPct",
         target AS "targetPct", gap = 0 AS "meetsTarget",
         recovered AS "recoveredNeeded", additional AS "additionalNeeded",
         round(100.0 * (on_time + recovered) / nullif(eligible, 0), 1)::float8 AS "recoveredPct",
         round(100.0 * (on_time + additional) / (eligible + additional), 1)::float8 AS "additionalPct",
         CASE WHEN gap IS NOT NULL
              THEN round(100.0 * (on_time + 1) / (eligible + 1), 1)::float8 END AS "oneAddedPct",
         months
  FROM scenarios;

  -- Keep the original public view shape so an earlier binary can reopen the same files.
  CREATE OR REPLACE VIEW quarters AS
  SELECT quarter, periods, total, "onTime", late, cancelled, eligible,
         "adjustedPct", "targetPct", "meetsTarget", "recoveredNeeded", "additionalNeeded",
         "recoveredPct", "additionalPct", "oneAddedPct"
  FROM quarter_totals;
`;
