# SLA Review

[Open the demo](https://swonyu.github.io/sla-review/) · [العربية](README.ar.md) · [SQL rules](src/server/database.ts#L23-L51) · [API examples](docs/engineering.md#requests)

**The June report says 85%. The service agreement says 92.4%.** Both use the same 85 on-time resolutions. The report counts all 100 closed tickets. The agreement excludes the eight cancellations, leaving 92 eligible tickets. At a 90% target, that changes the decision.

[![June report with 85 on-time tickets, seven late and eight cancelled. Each square opens the underlying ticket.](docs/overview.png)](https://swonyu.github.io/sla-review/)

## Investigate the result

1. Choose **8 cancelled tickets** to see which records the agreement excludes. Open a ticket to inspect its timestamps and the reason for its classification.
2. Choose **Compare months**. May still misses the target after the correction. April has no eligible tickets, so it gets no rate or verdict.
3. Open June in two tabs. Save a review in one and try to save a different decision in the other. The second tab keeps your note and asks you to check the newer review.
4. Use **Export evidence** to download the entire month. Filters change what you see. They never change the calculation. Notes stay out of the export.

The [public demo](https://swonyu.github.io/sla-review/) uses fictional tickets and a snapshot of the SQL results. Each browser keeps its own last 20 reviews per month. Use sample notes only. The [local app](#run-the-full-app) runs the Node.js service with persistent PostgreSQL storage.

## Check the calculation

The [standalone verifier](scripts/verify.mjs) only needs Node.js. From the repository root, pass it the JSON file downloaded from the demo.

```sh
node scripts/verify.mjs path/to/sla-review-2026-06.json
```

It recomputes the month in Riyadh time, the eligibility of each ticket, both denominators and the verdict. Change a single cancellation flag in a copy without changing the totals and the check fails. This tests internal consistency. It cannot authenticate a source system or detect records removed before a consistent export was produced.

## Run the full app

Use Node.js 22.14 or later and npm. No database installation, API key or account is required.

```sh
npm ci
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). The app stores its local database in `.data/` and retains every revision. Use `PORT` or `SLA_DATA_DIR` to change these defaults. Keep the directory on a local disk. A second server cannot safely use it at the same time.

## Try a different dataset

After `npm ci`, use the [July input](examples/july.json) to produce a new report in a separate in-memory database. This never changes the local app.

```sh
npm run -s reconcile examples/july.json > july-evidence.json
node scripts/verify.mjs july-evidence.json
```

The result is **9 of 10 eligible, exactly 90%**. Ticket `T-2607-003` missed the deadline by a millisecond. In a copy of the input, change its closing time from `10:30:00.001Z` to `10:30:00.000Z` and run the two commands again with that copy. The result becomes 10 of 10. [Input format and validation](docs/engineering.md#input-contract)

## Inspect the implementation

| Question | Code | Check |
| --- | --- | --- |
| Why did a displayed 90.0% miss? | [PostgreSQL aggregation](src/server/database.ts) | [Rounding boundary](tests/server/threshold.test.ts) |
| What if two reviewers save at once? | [Revision check](src/server/database.ts#L139-L155) | [Competing requests](tests/server/app.test.ts) |
| What if a second server opens the same data? | [Directory lock](src/server/app.ts#L87) | [Process and alias test](tests/server/ownership.test.ts) |
| Can I reproduce the result independently? | [Verifier](scripts/verify.mjs) | [Altered exports](tests/evidence/replay.test.mjs) |
| What if browser storage fails? | [Static demo storage](src/demo/browser.ts) | [Browser journeys](tests/browser/review.spec.ts) |

```sh
npm test
npx playwright install chromium webkit firefox
npm run check
```

`npm test` runs the server, import and verifier tests. `npm run check` builds both editions and runs the full suite, including browser checks in English and Arabic. [Architecture, API examples and operating limits](docs/engineering.md) · [Month comparison](docs/compare.png) · [Arabic on a phone](docs/mobile-ar.png)
