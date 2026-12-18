# From a service desk collection to a July report

Which month gets a ticket closed at 21:00 UTC on June 30? In Riyadh it’s midnight on July 1. The [reader](src/reader.ts) includes that ticket, excludes the first instant of August and sends the results to [PostgreSQL](../../scripts/reconcile.ts) for the SLA calculation.

[Open the Verify runs](https://github.com/swonyu/sla-review/actions/workflows/verify.yml) and look for **MongoDB to PostgreSQL (July replay)**. When the live checks pass, the run summary shows how many documents MongoDB examined and how many tickets met the deadline. The [workflow](../../.github/workflows/verify.yml) checks the SHA-256 of the MongoDB 8.0.40 package before unpacking it in the Ubuntu 24.04 runner’s temporary directory. It uses Node.js 26.15.1.

## Run it

Use Node.js 22.14 or later. For the live test and replay, put `mongod` from [MongoDB Community Server](https://www.mongodb.com/try/download/community) on your PATH. The example was tested with MongoDB 8.0.40 on macOS arm64. Start in the repository root.

```sh
npm ci
cd integrations/mongodb
npm ci
npm run typecheck
npm test
npm run test:live
npm run replay
```

The first five commands work without a database server. Each of the last two starts its own local MongoDB instance and runs PostgreSQL in memory with PGlite. No account, connection string, background service or production database is needed.

## Read the query plan

[July’s fixture](src/july.ts) contains 4,000 older records, two outside the window and the [11 source tickets](../../examples/july.json). The replay runs the same query before and after adding the [compound index](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-compound/) on `times.closedAt` and `ticketId`. These are `executionStats` from one run.

| Query | Documents examined | Index keys examined | Returned |
| --- | ---: | ---: | ---: |
| Before the index | 4,013 | 0 | 11 |
| With the index | 11 | 11 | 11 |

The index orders ties by ticket ID. The projection still needs each matching document for its opening time, policy and status. The figures describe work done for this distribution of dates. Elapsed time and plans can change with data and server version. The index adds storage and write costs.

Both reads must return the same records in the same order. PostgreSQL then counts 9 on time, 1 late and 1 cancelled. **9 of 10 eligible tickets met the deadline, exactly 90%.** The [independent check](../../scripts/compare.mjs) compares every projected ticket with the source. The exported bytes must match the [reference report](../../examples/july-report.json).

```text
SHA-256  59a58766a5508295e0ff32a56ddefc9791d82738b287b132a0095f8e79528725
```

## Where the checks stop

- The fixture requires a BSON date for the closing instant. BSON dates store milliseconds. This reader cannot recover finer timestamps once they have been written as BSON dates. An existing collection with missing dates or strings could silently omit rows from a date query. Validate the source before reusing this query.
- The reader requests only the ticket ID, two dates, allowed minutes and status. It rejects malformed or repeated results, an empty selection and more than 1,000 matches. The 1,001st result stops the import before SQL runs. [Unit tests](test/reader.test.ts) and [live boundary checks](test/live.integration.ts) exercise these paths.
- The [temporary server](src/temporary.ts) binds to loopback on an assigned port, with no authentication. Use the bundled synthetic data on a trusted machine. The child shuts down and the temporary directory is removed on normal exit or a handled interrupt. A force quit can leave sample files.
- This is a one-way replay in a fresh database. The main app still uses embedded PostgreSQL. It never connects to MongoDB or stores imported records during this exercise.
