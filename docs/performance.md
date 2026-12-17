# Reading a month alongside its quarter

The June report still contains 100 tickets when the archive grows from three months to ten years of history. Why did the request keep getting slower?

The [previous implementation](https://github.com/swonyu/sla-review/blob/c09f87a7532c5001efce62d26e305cad0063438e/src/server/database.ts) computed the monthly counts separately for the month list, quarter totals and selected month. It formatted every closing instant to find June’s tickets.

The [current reader](../src/server/database.ts#L133-L206) shares the pending aggregate query across fields in one read transaction. A subsequent request gets a fresh reader, so a new review is visible immediately. PostgreSQL groups by local month before formatting the label. The detail query can use the closing-time index from midnight in Riyadh up to, but excluding, the next month.

## Check the evidence

From the repository root, run `node scripts/read-samples.mjs`. It checks that the [recorded result digests](report-samples.jsonl) agree and recalculates this table. No packages are required.

The table compares the previous reader at `c09f87a` with the shared reader at `b95df65`. Both queries request the ticket list and review history. The current GraphQL reader also [skips lists the caller omits](../tests/server/report-fields.test.ts). The recorded timings predate that change.

All times are milliseconds, **median / p95**. SQL includes conversion to the report object. GraphQL times a separate in-process query through the service.

| Tickets | Reader | SQL | GraphQL | Added index bytes |
| ---: | --- | ---: | ---: | ---: |
| 148 | Previous | 2.253 / 2.752 | 2.792 / 3.627 | 0 |
| 148 | Shared | 1.812 / 2.622 | 2.351 / 3.121 | 16,384 |
| 60,148 | Previous | 119.356 / 121.051 | 120.345 / 122.137 | 0 |
| 60,148 | Shared | 22.946 / 23.278 | 23.585 / 24.094 | 1,998,848 |
| 120,148 | Previous | 199.179 / 200.813 | 200.356 / 201.484 | 0 |
| 120,148 | Shared | 43.842 / 45.206 | 44.555 / 45.618 | 3,981,312 |

**What it costs.** Building the index takes space and adds work to ticket inserts. The aggregate still reads the full history once, even when the caller asks for just one month’s summary. The [review save benchmark](review-writes.md) measures a different operation. The new save checks for an eligible ticket without calculating monthly rates.

## Run a fresh comparison

Use a checkout with Git history and Node.js 22.14 or later. The [driver](../scripts/measure-reports.ts) uses a fresh in-memory database. It never opens the app’s data directory.

```sh
npm ci
npm run -s benchmark samples
npm run -s benchmark plans
```

The first run prints one JSON record per size with sample times, index size and two SHA-256 digests. The second includes the aggregate query plans. For the earlier reader, extract the same baseline in a new temporary directory and copy only the driver.

```sh
previous=$(mktemp -d)
git archive c09f87a7532c5001efce62d26e305cad0063438e | tar -x -C "$previous"
cp scripts/measure-reports.ts "$previous/scripts/"
(cd "$previous" && npm ci && node --import tsx scripts/measure-reports.ts samples)
```

To measure the shared reader used in the table, repeat the temporary directory steps with `b95df65` in place of `c09f87a7532c5001efce62d26e305cad0063438e`. Compare both digests at each size before comparing timings. To reproduce the run order, use **previous, shared, shared, previous, shared, previous, previous, shared**. Run one process at a time.

## Method and limits

- Node.js 24.14.0 on macOS arm64, PGlite 0.6.3. The archive adds 1,000 synthetic closures per month for 60 and then 120 months. The 148 sample tickets remain unchanged. Inserts, statistics collection and startup are outside the timing window.
- Each process reads the period list, quarter list and June report. It then requests the same scope through GraphQL. For each size it captures a reference, warms both paths twice more, then measures 13 pairs. Every result must equal its reference.
- Each row pools 52 measurements from four processes. The median averages the two middle observations. The p95 uses the 50th sorted observation. Background activity and runtime versions affect the results.
- This measures warm single-reader execution on one machine. It excludes HTTP, browser rendering and concurrent clients. It cannot establish production response times or server capacity.

[Shared read and revision tests](../tests/server/aggregate-read.test.ts) · [Month boundaries](../tests/server/report-months.test.ts) · [Quarter calculation](../src/server/quarters.ts) · [MongoDB query plan](../integrations/mongodb/README.md)
