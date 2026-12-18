# What if a review lands halfway through a report?

A June report reads its summary first and its review history second. The [test](test/concurrency.ts) commits a review on another connection between those reads. It waits for the actual SQL result and the commit, so the order never depends on a sleep timer.

## Run it

Use Node.js 22.24.0 or 26.15.1 and a non-root Unix account. Put `initdb` and `pg_ctl` from the same PostgreSQL server installation on your PATH. Start in the repository root.

```sh
npm ci
cd integrations/postgresql
npm ci
npm run typecheck
npm test
```

If the Unix socket path is too long, run `TMPDIR=/tmp npm test` from `integrations/postgresql`. The runner creates a private directory under that shorter path.

Both Node.js versions were tested locally with PostgreSQL 18.7 on macOS arm64. The [temporary server](src/temporary.ts) uses a private directory and a Unix socket with TCP disabled. It ignores PostgreSQL environment settings. The tests load the [sample data](../../src/server/database.ts) and generate [synthetic tickets](test/snapshot.ts) for the export. The runner stops the server and removes its files on success, failure or a handled interrupt. A force kill can leave the process and files behind.

## Check a deadline change

The same run checks the [June 16 proposal](https://swonyu.github.io/sla-review/#policy/2026-06/90/55/exclude/2026-06-16) in a read-only PostgreSQL transaction. Of 92 eligible tickets, 47 keep their existing deadlines. The other 45 get a 55-minute deadline. The test checks that only `T-2606-092` and `T-2606-098` change outcome. June still reaches the 90% target with 83 on time.

## Read the result

| Read-only transaction | Summary revision | Newest review | Both on refresh |
| --- | ---: | ---: | ---: |
| Default `READ COMMITTED` | 0 | 1 | 1 |
| `REPEATABLE READ` | 1 | 1 | 2 |

The first row deliberately reproduces a split report. Each statement can see a newer commit. The second run starts from revision 1 and holds the same snapshot across both fields. A fresh request sees revision 2.

Another writer then saves an assignment at June revision 3 while a save based on revision 2 is in progress. The stale save and its replay must both return 409. Retrying at revision 3 without addressing the open assignment must return 422 and leave the assignment intact.

For May, a temporary constraint rejects the assignment insert. The review must roll back with it. Eight connections then read revision 0 before any can insert. Exactly one save must return 201 and seven must return 409. The next GraphQL request must show only the winner’s note and assignment together at revision 1.

The test passes a [native adapter](src/store.ts) to the same [report and review handlers](../../src/server/api.ts) the app uses. The test also compares selected quarterly, monthly and ticket fields for April through June with PGlite. The app still uses embedded PGlite. This exercise covers the handlers and SQL on separate connections, without HTTP or a production database.

## Can 90,000 rows hide a missing ticket?

Yes. The [July test](test/snapshot.ts) reads 256 tickets in order of closure time, breaking ties by ID. A second connection then commits a correction. Ticket `J-90000` moves from last to fourth, one microsecond after midnight on July 1 in Riyadh.

The next query sees the new order. `OFFSET 256` skips the first 256 tickets in that order, including the one that just moved. The last ticket on page one has slipped to position 257.

| Read | Rows | What happened |
| --- | ---: | --- |
| Separate queries with `OFFSET` | 90,000 | Page two starts with `J-00256` again. The export misses `J-90000`. |
| One cursor during the same correction | 90,000 | Every ID appears once. `J-90000` is still last and late. |
| New cursor after the commit | 90,000 | `J-90000` is fourth and on time. |

The test checks the order and every field against the generated ticket data. It also compares a SHA-256 digest of the full rows against reads taken before and after the correction. Both cursors deliver 351 pages of 256 rows and a final 144.

Reserve one idle PostgreSQL client for the [exporter](src/snapshot.ts). Finish any pending queries first and keep the client dedicated to this export until it settles. The exporter rejects a second export on that client. It cannot detect unrelated queries already in flight.

The forward-only cursor runs inside a read-only `REPEATABLE READ` transaction. It reads the [outcomes view](../../src/server/database.ts) from midnight July 1 up to but excluding midnight August 1 in Riyadh. It returns only the ID, opening and closing times in Unix microseconds as decimal strings, allowed minutes, cancellation flag and SLA outcome. Review notes stay out.

The exporter waits for each write before fetching again. That bounds rows per fetch on the client. PostgreSQL may still sort the month, and a slow writer keeps the transaction and snapshot open. Cancellation is checked between operations. A failed write rolls back the transaction, but any bytes already written remain. Write to a temporary destination and publish it only after success.

This example runs in the native PostgreSQL test. The browser export and its limits are unchanged.
