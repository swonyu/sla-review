# Saving a review

A save needs the latest revision and at least one eligible ticket. At `b1c26a9`, the service queried the monthly summaries to check the request and again to guard the insert. The [current transaction](../src/server/database.ts#L214-L261) checks for a non-cancelled ticket in the same Riyadh month as the report. If none qualifies, a second existence check distinguishes a month of cancellations from a missing month.

The insert rechecks the revision and eligibility. A [competing save](../tests/server/app.test.ts) for the same revision gets HTTP 409. If the assignment fails, [the whole transaction rolls back](../tests/server/followUp.test.ts) and the reviewer can retry that revision.

## Time per attempt

The last two columns show **median / p95 in milliseconds** for 96 timed calls to [`writeReview`](../src/server/api.ts#L72-L102) per month per version. Both versions returned the same responses, selected summary fields and review history after excluding server timestamps.

| Month     | Eligible / total | Result             |         `b1c26a9` |       Current |
| --------- | ---------------: | ------------------ | ----------------: | ------------: |
| June      |         92 / 100 | 201 saved          |   69.819 / 77.273 | 1.337 / 2.150 |
| July      |  81,000 / 90,000 | 201 saved          | 144.370 / 153.250 | 1.101 / 1.907 |
| August    |       0 / 11,000 | 422 cancelled only |   37.558 / 40.483 | 1.409 / 1.722 |
| September |            0 / 0 | 404 unknown month  |   34.324 / 36.219 | 0.217 / 0.455 |

A separate `EXPLAIN ANALYZE` on the same fixture showed why July can be quick. The new eligibility query scanned past the 148 sample tickets and stopped at the first July ticket. The previous summary query scanned all 101,148 rows. August required checking all 11,000 cancellations even with the new query.

Treat the times as local observations. Two preliminary runs of the same new code gave July medians of 0.991 and 1.659 ms. Those runs are outside the table. The six recorded July medians for the new code ranged from 0.892 to 1.463 ms.

## Reproduce

Use Node.js 22.14 or later in the repository root. Run one fresh measurement, then check the [recorded samples](review-write-samples.jsonl) and recalculate the table.

```sh
npm ci
node --import tsx scripts/measure-saves.ts
node --import tsx scripts/measure-saves.ts compare
```

For a fresh comparison, use a checkout with Git history. Copy only the [driver](../scripts/measure-saves.ts) into a temporary copy of the earlier revision. Run one process at a time, reversing the order after each pair.

```sh
previous=$(mktemp -d)
git archive b1c26a9 | tar -x -C "$previous"
cp scripts/measure-saves.ts "$previous/scripts/"
(cd "$previous" && npm ci)
for round in 1 2 3; do
  (cd "$previous" && node --import tsx scripts/measure-saves.ts b1c26a9)
  node --import tsx scripts/measure-saves.ts
  node --import tsx scripts/measure-saves.ts
  (cd "$previous" && node --import tsx scripts/measure-saves.ts b1c26a9)
done > "$previous/runs.jsonl"
node --import tsx scripts/measure-saves.ts compare "$previous/runs.jsonl"
```

## Scope and checks

- Node.js 24.24.0 on macOS arm64, PGlite 0.6.3. Each process starts with a fresh in-memory database containing 148 sample tickets, adds 101,000 synthetic closures and runs `ANALYZE`. July mixes on-time, late and cancelled tickets. August contains only cancellations.
- Each attempt submits a flagged review with a follow-up. The driver checks the status, saved fields, revision sequence and row count. The GraphQL check requests the period, total, eligible count, revision and review history. It omits ticket rows. The comparison requires identical SHA-256 digests for each month across runs. The digest covers all responses and the report, excluding server-generated creation times.
- Six processes per version each make four warmup calls and 16 timed calls per month. The median averages the 48th and 49th sorted times. The p95 is the 92nd. The timer excludes startup, data preparation, GraphQL reads and assertions.
- These are warm, sequential service calls on one machine. Background activity affects the results. HTTP, browser work, disk persistence and competing writers are outside this measurement.

[Month boundaries and historical timestamps](../tests/server/review-window.test.ts) · [GraphQL field selection](../tests/server/report-fields.test.ts)
