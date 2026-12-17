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

Both Node.js versions were tested locally with PostgreSQL 18.7 on macOS arm64. The [temporary server](src/temporary.ts) uses a private directory and a Unix socket with TCP disabled. It ignores PostgreSQL environment settings and loads only the [sample data](../../src/server/database.ts). The runner stops the server and removes its files on success, failure or a handled interrupt. A force kill can leave the process and files behind.

## Read the result

| Read-only transaction | Summary revision | Newest review | Both on refresh |
| --- | ---: | ---: | ---: |
| Default `READ COMMITTED` | 0 | 1 | 1 |
| `REPEATABLE READ` | 1 | 1 | 2 |

The first row deliberately reproduces a split report. Each statement can see a newer commit. The second run starts from revision 1 and holds the same snapshot across both fields. A fresh request sees revision 2.

Another writer then saves an assignment at June revision 3 while a save based on revision 2 is in progress. The stale save and its replay must both return 409. Retrying at revision 3 without addressing the open assignment must return 422 and leave the assignment intact.

For May, a temporary constraint rejects the assignment insert. The review must roll back with it. Eight connections then read revision 0 before any can insert. Exactly one save must return 201 and seven must return 409. The next GraphQL request must show only the winner’s note and assignment together at revision 1.

The test passes a [native adapter](src/store.ts) to the same [report and review handlers](../../src/server/api.ts) the app uses. The test also compares selected quarterly, monthly and ticket fields for April through June with PGlite. The app still uses embedded PGlite. This exercise covers the handlers and SQL on separate connections, without HTTP or a production database.
