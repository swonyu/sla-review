# SLA Review

[Open the demo](https://swonyu.github.io/sla-review/) · [Check the quarter](https://swonyu.github.io/sla-review/#quarter/2026-Q2) · [Investigate July](https://swonyu.github.io/sla-review/verify.html#incident) · [Test a rule](https://swonyu.github.io/sla-review/#policy/2026-05) · [Check a file](https://swonyu.github.io/sla-review/verify.html) · [العربية](README.ar.md) · [SQL rules](src/server/database.ts#L34-L64) · [API examples](docs/engineering.md#requests)

**The June report says 85%. The service agreement says 92.4%.** Both use the same 85 on-time resolutions. The report counts all 100 closed tickets. The agreement excludes the eight cancellations, leaving 92 eligible tickets. At a 90% target, that changes the decision.

[![June report with 85 on-time tickets, seven late and eight cancelled. Each square opens the underlying ticket.](docs/overview.png)](https://swonyu.github.io/sla-review/)

[Build and test results](https://github.com/swonyu/sla-review/actions/workflows/verify.yml) · [Trace a MongoDB record](integrations/mongodb/README.md) · [GraphQL read times](docs/performance.md) · [Review save times](docs/review-writes.md) · [Rehearse a restore](#can-a-restore-lose-a-review)

## Investigate the result

The report opens in dark mode. Use the sun or moon in the header to switch themes. The report and file checker remember the setting in the same browser when storage is available. Printouts use a white background.

1. Choose **8 cancelled tickets** to see exactly what the agreement excludes. Select a ticket to inspect its deadline. Any count under the grid also opens the matching records.
2. Choose **Compare months**. May still misses the target after the correction. April has no eligible tickets, so it gets no rate or verdict.
3. Open June in two tabs. Save a review in one and try to save a different decision in the other. The second tab keeps your note and asks you to check the newer review.
4. Use **Export evidence** to download the entire month. Filters change what you see. They never change the calculation. Review notes and assignments stay out of the export.

The [public demo](https://swonyu.github.io/sla-review/) uses fictional tickets and a snapshot of the SQL results. Each browser keeps its own last 20 reviews per month. Use sample notes only. The [local app](#run-the-full-app) runs the Node.js service with persistent PostgreSQL storage.

## June passed. Did the quarter?

[Open Q2](https://swonyu.github.io/sla-review/#quarter/2026-Q2) and expand **What would it take to reach the target?** The team resolved **115 of 128** eligible tickets on time. That’s **89.8%**, just below the 90% target shared by all three months. June contributes 92 tickets, May 36 and April none. Averaging monthly percentages would give May as much weight as June.

Resolving one late ticket in time would have been enough (116 of 128). Adding a new on-time ticket increases both counts (116 of 129), so the team would still fall short. It would take two (117 of 130). The [PostgreSQL view](src/server/quarters.ts) calculates both scenarios without changing the source tickets.

## What if the report leaves out a ticket?

[Investigate the July incident](https://swonyu.github.io/sla-review/verify.html#incident). The export shows **8 of 9 on time (88.9%)**. The source shows **9 of 10 (90.0%)**. Inspect `T-2607-001`. Its closing time was exactly the deadline, at midnight on July 1 in Riyadh.

Try three ways to select July from the same records. Excluding midnight reproduces the gap. Use UTC and the row count looks right, but an August ticket replaces the missing one. Include midnight in Riyadh and all 11 records match. One cancellation stays outside the rate.

Download a handover in English and Arabic or print the result. Keep the original export on hold until the reporting team checks which query actually ran. The [cutoff test](src/client/incident.ts) explains one way to reproduce the problem. It cannot identify the cause on its own.

[Compare the files yourself](https://swonyu.github.io/sla-review/verify.html#source). Choose **Omit midnight ticket** or **Restore ticket** and download the source and either export. You can also use local files. The comparison runs in your browser.

Try both files with Node.js from the repository root. No package installation is needed.

```sh
node scripts/compare-files.mjs examples/july.json examples/july-report.json
node scripts/compare-files.mjs examples/july.json examples/july-missing-midnight.json
```

The first command exits with 0. The second prints `Missing from export T-2607-001` and exits with 1. Invalid input exits with 2. The [comparison](scripts/compare.mjs) joins by ID and checks each timestamp, time limit and cancellation flag. Both files can agree even if the source is incomplete.

## Print the month

Select **Print** beside **Export evidence** and choose your browser’s PDF option. The [one-page brief](src/client/MonthlyBrief.tsx) includes the original percentages, target decision and closest missed deadlines in Riyadh time. April lists the cancellations instead. The printout covers the whole month. A search, a simulated rule and private review notes stay off the page.

## Who checks a disputed result?

In June, choose **Record review** and **Assign to a team**. Pick **Reporting**, **Check cancellation exclusions** and a due date. Enter a sample note and choose **Save assignment**. Close the history. The report now shows the team, task and due date.

Open **Review history** and choose **Update follow-up**. Change the assignment or select **Mark follow-up complete** and record the outcome. The history preserves both versions. The [follow-up rules](src/shared/followUp.ts) keep an open assignment from disappearing if another client submits a plain review. No one receives a message.

[See how the API handles a conflict](docs/engineering.md#requests) · [Run through the two-tab case](tests/browser/followUp.spec.ts)

## How far did May miss?

[Open May’s tickets](https://swonyu.github.io/sla-review/#policy/2026-05). The team closed 30 of 36 eligible tickets within an hour. It needed 33 to reach 90%. The three closest misses ran **1, 6 and 11 minutes** over the deadline. Open any of them to see its source timestamps.

Choose **Try 71 min**. The same tickets now score 33 of 36, or **91.7%**. The service didn’t get faster. The rule changed. Set 70 minutes to see why one minute matters.

**Copy rule link** shares the sample month, target, time limit and treatment of cancellations. A simulation never changes tickets, reviews or the [export](#check-the-calculation).

## Check the calculation

[Try a one-millisecond change](https://swonyu.github.io/sla-review/verify.html). The July example has nine on-time tickets, one late ticket and one cancellation. Choose **Subtract 1 ms**. Ticket `T-2607-003` now closes exactly on its deadline, but the file still says late. The checker identifies the ticket and shows both outcomes.

Choose **Restore original** to undo the change or **Choose JSON file** to check the June export on your device. The page reads a file of up to 1 MB in memory. It never uploads or stores the file.

To run the same check from a terminal, keep [verify.mjs](scripts/verify.mjs) and [audit.mjs](scripts/audit.mjs) together. From the repository root, use Node.js without installing packages.

```sh
node scripts/verify.mjs examples/july-report.json
node scripts/verify.mjs path/to/sla-review-2026-06.json
```

The [independent calculation](scripts/audit.mjs) uses timestamps and cancellation flags to rebuild the month, ticket outcomes, denominators and target decision. A match establishes internal consistency. It cannot certify the source or prove the export includes every ticket.

## Run the full app

Use Node.js 22.24.0 or 26.15.1 with npm. No database installation, API key or account is required.

```sh
npm ci
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). The app stores its local database in `.data/` and retains every revision. Use `PORT` or `SLA_DATA_DIR` to change these defaults. Keep the directory on a local disk. A second server cannot safely use it at the same time.

On Ubuntu 24.04, [a test run with Node.js 24.14.0](https://github.com/swonyu/sla-review/actions/runs/50123977402) stopped at the same V8 WebAssembly check reported in [nodejs/node#66366](https://github.com/nodejs/node/issues/66366).

## Can a restore lose a review?

Run `npm run -s drill` after `npm ci`. The [recovery drill](scripts/drill.ts) opens a temporary database, saves a review and assignment over REST, and checks that a stale edit returns HTTP 409. It closes the database before copying it. With `PG_VERSION` missing, startup must stop before an empty database can replace the missing history.

The drill then restores that file and reads the copy through GraphQL. It checks the review and assignment separately from the SHA-256 digest of the 100-ticket June export. The digest should match a fresh download from the demo. The drill takes no arguments and ignores `SLA_DATA_DIR` and `PORT`. [Recovery steps and limits](docs/engineering.md#restoring-a-local-copy)

## Try a different dataset

After `npm ci`, use the [July input](examples/july.json) to produce a new report in a separate in-memory database. This never changes the local app.

```sh
npm run -s reconcile examples/july.json > july-evidence.json
node scripts/verify.mjs july-evidence.json
```

The result is **9 of 10 eligible, exactly 90%**. Ticket `T-2607-003` missed the deadline by a millisecond. In a copy of the input, change its closing time from `10:30:00.001Z` to `10:30:00.000Z` and run the two commands again with that copy. The result becomes 10 of 10. [Input format and validation](docs/engineering.md#input-contract)

## What changes as the archive grows?

June has the same 100 tickets with or without ten years of older closures. In a [local benchmark](docs/performance.md) with 120,148 synthetic tickets, sharing one SQL aggregation and indexing the closing time reduced the median combined GraphQL read from **200.4 ms to 44.6 ms**. Both versions returned the same data. Run `node scripts/read-samples.mjs` to recalculate the table or `npm run benchmark` after installation to measure your own machine.

A [separate benchmark of review saves](docs/review-writes.md) used 101,148 synthetic tickets and timed 96 attempts per month per version. July’s first ticket qualified, so the new eligibility check stopped there. The median July save fell from **144.4 ms to 1.1 ms**. In August the check had to rule out all 11,000 cancelled tickets. These timings cover the local service with an in-memory database, excluding HTTP and browser work.

The [optional MongoDB replay](integrations/mongodb/README.md) follows July’s 11 tickets through an indexed query, a PostgreSQL calculation and an independent file comparison. It checks the two midnight boundaries and rejects a partial import. The main app needs no separate database server.

In the [optional PostgreSQL concurrency test](integrations/postgresql/README.md), a second connection saves a review between two field reads in one GraphQL request. Compare two isolation levels, then watch eight writers compete for one revision.

## Inspect the implementation

| Question | Code | Check |
| --- | --- | --- |
| Why did a displayed 90.0% miss? | [PostgreSQL aggregation](src/server/database.ts) | [Rounding boundary](tests/server/threshold.test.ts) |
| How do 70 and 71 minutes differ? | [Policy calculation](src/shared/policy.ts) | [Thresholds](tests/server/policy.test.ts) · [Replay and export](tests/browser/policy.spec.ts) |
| Could two different files produce the same rate? | [Match by ticket ID](scripts/compare.mjs) | [Swapped IDs](tests/evidence/compare.test.mjs) · [Browser comparison](tests/browser/source.spec.ts) |
| What if two reviewers save at once? | [Revision check](src/server/database.ts#L208-L246) | [Competing requests](tests/server/app.test.ts#L109-L130) |
| What if saving the assignment fails? | [Review and assignment transaction](src/server/database.ts#L223-L255) | [Rollback and retry](tests/server/followUp.test.ts#L19-L39) |
| What if a second server opens the same data? | [Directory lock](src/server/app.ts#L89-L124) | [Process and alias test](tests/server/ownership.test.ts) |
| Can I reproduce the result independently? | [Verifier](scripts/audit.mjs) | [Altered exports](tests/evidence/audit.test.mjs) · [Offline check](tests/browser/verify.spec.ts) |
| What if browser storage fails? | [Static demo storage](src/demo/browser.ts) | [Browser journeys](tests/browser/review.spec.ts) |

```sh
npm test
npx playwright install chromium webkit firefox
npm run check
```

`npm test` runs the server, import and verifier tests. `npm run check` builds both editions and runs those tests, the restore drill and browser checks in English and Arabic. The optional MongoDB and PostgreSQL integration tests run separately. [Architecture, API examples and operating limits](docs/engineering.md) · [Month comparison](docs/compare.png) · [Arabic on a phone](docs/mobile-ar.png)
