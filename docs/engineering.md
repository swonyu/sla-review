# How a ticket reaches the report

[Interactive demo](https://swonyu.github.io/sla-review/) · [English](../README.md) · [العربية](../README.ar.md) · [Setup and tests](development.md) · [API](api.md) · [File formats](evidence.md#file-formats)

Search for `T-2606-001` in the [June report](https://swonyu.github.io/sla-review/). The first ticket closed at `2026-05-31T21:00:00.000Z`. It took exactly an hour. Why does it count as an on-time resolution in June?

## The rule

That UTC instant was midnight on June 1 in `Asia/Riyadh`. The closing month decides which report gets the ticket. Cancellations are excluded regardless of duration. For every other ticket, closing exactly at the limit counts as on time. A millisecond later is late.

For June, divide 85 by all 100 closures to reproduce the original report. Exclude the eight cancellations and divide the same 85 by 92 to apply the agreement. Seven late tickets still count in the denominator.

| Month | On time | Late | Cancelled | All closed | Eligible | Reported | Per agreement | Outcome |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| June | 85 | 7 | 8 | 100 | 92 | 85.0% | 92.4% | Met |
| May | 30 | 6 | 4 | 40 | 36 | 75.0% | 83.3% | Missed |
| April | 0 | 0 | 8 | 8 | 0 | No rate | No rate | No decision |

The [SQL views](../src/server/database.ts#L34-L64) compute both rates and compare `100 × onTime` with `targetPct × eligible` before rounding. When no tickets qualify, the report deliberately suppresses both rates. A month with no closed tickets has no report.

The [threshold regression](../tests/server/threshold.test.ts) uses 188 of 209 tickets. That displays as 90.0%. The comparison is `18,800 < 18,810`, so the target was missed.

[Compare the three months](months.png) · [Inspect one ticket](ticket.png)

## Comparing a quarter

The [quarter view](../src/server/quarters.ts) groups the monthly rows by Gregorian quarter in Riyadh. It adds the counts before division. [Q2](https://swonyu.github.io/sla-review/#quarter/2026-Q2) contains 148 closed tickets, with 20 cancellations, 115 on time and 13 late. The result is `(85 + 30) / (92 + 36)`, or **89.8%**. April has a row with zero eligible tickets. A missing April row would instead suppress the entire quarterly rate.

The comparison uses a common monthly target as a benchmark. It makes no assumption about an additional quarterly obligation. If the three monthly targets differ, the rate remains visible without a verdict. If no tickets qualify, both rate and verdict are absent.

For a target `t`, eligible count `n` and on-time count `s`, the shortfall in hundredths of a ticket is `g = max(t × n − 100 × s, 0)`. Moving one closure from late to on time reduces `g` by 100. Adding an on-time ticket reduces it by only `100 − t`, since the eligible count grows too. Rounding up after division gives the minimum change for each scenario. At 100%, no number of extra on-time tickets can offset an existing miss. The [database tests](../tests/server/quarters.test.ts) cover incomplete quarters, different targets and rounding. The [browser tests](../tests/browser/quarter.spec.ts) also compare the export bytes before and after a simulation.

## Testing a proposed rule

The [simulator](../src/shared/policy.ts) reads the full report already in memory. Filtering the log never changes its inputs. Set a whole target from 1 to 100 percent, a common limit from 1 to 1,440 minutes or the original ticket limits, and the treatment of cancellations. A counted cancellation is a miss and never becomes a late ticket that could be rescued by a longer deadline.

For a target `t` and eligible count `n`, the required number of on-time closures is `ceil(t × n / 100)`. Compare counts before rounding. With no eligible tickets the result has no target decision. With a shortfall, sort late tickets by the time past their deadlines, down to the microsecond, breaking ties by ticket ID. Show only enough misses to close the gap, or every actionable miss if there are too few.

To find the shortest common limit, sort non-cancelled tickets by duration. Take the duration of the last ticket needed to meet the target and round up to a whole minute, with a minimum of one. In [May](https://swonyu.github.io/sla-review/#policy/2026-05), the 33rd fastest closure took 71 minutes. At 70 minutes only 32 qualify. If too many tickets are cancelled or the duration exceeds the supported 24 hours, the tool cannot suggest a valid limit. A simulated pass is a change in measurement. It provides no evidence of faster resolution.

### Why the opening date matters

The report selects tickets by **closing month**. A new deadline can take effect by **opening date**. A request opened at 23:59 on June 15 in Riyadh keeps its original deadline even if it closes on June 16. Applying the rule by closing date would change the agreement for a ticket already in progress.

[Try the example](https://swonyu.github.io/sla-review/#policy/2026-06/90/55/exclude/2026-06-16). The 47 earlier non-cancelled openings keep their recorded deadlines. To find the shortest new limit, subtract the earlier on-time count from the number required, then rank only the 45 later openings by duration. If the remaining openings cannot close the gap, extending their deadline cannot fix the result. The target and cancellation rule apply to the whole report.

The [SQL calculation](../src/server/proposal.ts) uses `AT TIME ZONE 'Asia/Riyadh'` and compares intervals directly. [TypeScript](../src/shared/policy.ts) computes the opening day in Riyadh and compares the original microsecond timestamps. [The cross-check](../tests/server/proposal.test.ts) covers each of 91 start dates under both cancellation settings. A separate case switches two outcomes in opposite directions. The total stays unchanged, so the browser checks the changed IDs too. [Try the HTTP request](api.md#check-a-proposed-deadline) or [run it on PostgreSQL](../integrations/postgresql/README.md#check-a-deadline-change).

[Rule links](../src/client/policyLink.ts) are URL fragments restricted to the three sample months and bounded settings. The copy action discards the query string and includes no notes, ticket IDs or timestamps. For example, [`#policy/2026-05/90/71/exclude`](https://swonyu.github.io/sla-review/#policy/2026-05/90/71/exclude) selects May, a 90% target, 71 minutes and excluded cancellations. Opening the link recalculates with the sample in that copy of the app. [Browser tests](../tests/browser/policy.spec.ts) check unchanged export bytes, draft preservation and clipboard failure.

## Code and tests

The [report](../src/client/main.tsx) and [file checker](../src/client/verify.tsx) share the [language and theme controls](../src/client/Site.tsx). The report uses [shared types](../src/shared/contract.ts) across both storage adapters. The checker reads files independently of either store.

| Question | Code | Check |
| --- | --- | --- |
| Why did a displayed 90.0% miss? | [PostgreSQL aggregation](../src/server/database.ts) | [Rounding boundary](../tests/server/threshold.test.ts) |
| How do 70 and 71 minutes differ? | [Policy calculation](../src/shared/policy.ts) | [Thresholds](../tests/server/policy.test.ts) · [Replay and export](../tests/browser/policy.spec.ts) |
| Could two different files produce the same rate? | [Match by ticket ID](../scripts/compare.mjs) | [Swapped IDs](../tests/evidence/compare.test.mjs) · [Browser comparison](../tests/browser/source.spec.ts) |
| What if two reviewers save at once? | [Revision check](../src/server/database.ts#L214-L252) | [Competing requests](../tests/server/app.test.ts#L109-L130) |
| What if saving the assignment fails? | [Review and assignment transaction](../src/server/database.ts#L229-L261) | [Rollback and retry](../tests/server/followUp.test.ts#L19-L39) |
| Can HTTP respond while SQL is unavailable? | [Readiness query](../src/server/readiness.ts) | [Missing tables and a stalled read](../tests/server/readiness.test.ts) |
| Which assignment survives a restart? | [Local service check](../scripts/service-check.ts) | [Run the example](service.md) · [Reject incomplete receipts](../tests/server/service-check.test.ts) |
| What if a second server opens the same data? | [Directory lock](../src/server/app.ts#L91-L126) | [Process and alias test](../tests/server/ownership.test.ts) |
| Can I reproduce the result independently? | [Verifier](../scripts/audit.mjs) | [Altered exports](../tests/evidence/audit.test.mjs) · [Offline check](../tests/browser/verify.spec.ts) |
| What if browser storage fails? | [Static demo storage](../src/demo/browser.ts) | [Browser journeys](../tests/browser/review.spec.ts) |
| What changes in Arabic? | [Locale and digits](../src/client/locale.ts) | [Ticket counts](../tests/server/arabicTickets.test.ts) · [Navigation](../tests/browser/navigation.spec.ts) |
| Can the summary and history disagree during a read? | [Native PostgreSQL adapter](../integrations/postgresql/src/store.ts) | [Isolation test](../integrations/postgresql/README.md) |

## Local request path

1. The [React client](../src/client/api.ts) requests the period list, quarters, summary, source records and recent reviews together. A GraphQL query executes in a single database transaction.
2. [PGlite](https://pglite.dev/) runs PostgreSQL in the Node process. The sample seeds only missing ticket IDs. Reopening the database keeps existing decisions.
3. [Review submission](../src/server/database.ts#L214-L261) checks the expected revision and looks for an eligible ticket. The insert rechecks both conditions. A unique key on `(period, revision)` allows only one of two [competing saves](../tests/server/app.test.ts#L109-L130) to succeed. The other gets HTTP 409. The reviewer can reload the history and choose again without retyping the note or assignment.
4. The [export](../src/client/evidence.ts) includes the complete period even when a table filter is active. It explicitly selects permitted fields. The [verifier](../scripts/audit.mjs) computes outcomes from raw timestamps, limits and cancellation flags without loading the SQL views or the dashboard.

A review records a decision. It never changes a ticket or a historical percentage. [Recover a draft](development.md#recover-a-draft-after-a-conflict) to see how the UI handles a stale revision.

### One aggregate read per report

The [reader](../src/server/database.ts#L162-L212) shares one aggregate query across the period list, quarters and report summary. For an existing month, GraphQL [loads tickets and reviews only when requested](../tests/server/report-fields.test.ts). A summary alone takes one SQL query, a summary with reviews takes two, and the full report with tickets and reviews takes three.

The [internal view](../src/server/quarters.ts) returns each quarter with its month rows. The original `quarters` view keeps its column list so an older version can reopen the same data. PostgreSQL cannot remove an extra view column with `CREATE OR REPLACE VIEW`. The [regression tests](../tests/server/aggregate-read.test.ts) check the column contract and verify a fresh revision after a write. Create a new reader after a write if a future transaction mixes reads and writes.

One transaction can still see two revisions when the database has separate writers. In the [native PostgreSQL exercise](../integrations/postgresql/README.md), another connection commits between the summary and the history reads. Under `READ COMMITTED`, the report shows summary revision 0 and review 1. Under `REPEATABLE READ`, both fields stay at revision 1 until a new request sees revision 2. The exercise uses separate connections. The local app uses one embedded PGlite instance.

[Measure the combined query](performance.md) · [Replay a MongoDB collection](../integrations/mongodb/README.md)

### Which months accept a review?

The report and the save use the same [month boundaries](../src/server/database.ts#L141-L160). A ticket closed at midnight on July 1 in Riyadh counts in July. One closed at midnight on August 1 counts in August. The [ticket reader](../src/server/database.ts) retrieves the opening and closing times as decimal strings of whole microseconds since the Unix epoch. It converts only the whole milliseconds to a JavaScript date and appends the remaining digits when needed. This preserves [historical UTC timestamps](../tests/server/review-window.test.ts) even when the database session uses a different time zone.

The eligibility check can stop at the first non-cancelled ticket. If it finds none, a second check distinguishes a month with no tickets (404) from one with only cancellations (422 for a current revision). For an existing month, a stale revision takes precedence (409). The [save benchmark](review-writes.md) times successful saves and the 404 and 422 responses. Separate tests cover [revision conflicts](../tests/server/app.test.ts#L109-L130) and [rollback after an assignment fails](../tests/server/followUp.test.ts#L19-L39).

## Printed monthly brief

The [print layout](../src/client/monthlyBrief.css) uses the current report even if the ticket log is filtered. The [brief](../src/client/MonthlyBrief.tsx) reads the summary and tickets only. It prints the original SLA, never a simulation. Late tickets are ordered by elapsed time beyond their own limit. At most three appear on the sheet. April lists its eight exclusions. The JSON filename identifies the corresponding full export.

The report stays mounted during print preview. An open modal would make the report inaccessible to a PDF generator, so the [panel](../src/client/Panel.tsx) releases the modal until the browser finishes printing. The [browser test](../tests/browser/brief.spec.ts) checks draft recovery and waits for the review to close before following a queued rule link.

## Follow-up lifecycle

A flagged decision may include a team, a task and a Gregorian due date. The date has no time zone or time of day. The [submission parser](../src/server/submission.ts) validates the fields. The [transition rules](../src/shared/followUp.ts) run after the revision check inside the transaction.

While an assignment is open, the next revision must either supply the full revised assignment or acknowledge completion with `"followUp":"complete"` and an outcome note. The service copies the details from the latest revision. A client cannot close a newer assignment with stale details. A flag without a team remains valid when no assignment is open.

The SQL write appends a review and its optional child row in the same transaction. The [rollback test](../tests/server/followUp.test.ts) forces the child insert to fail and then retries the same revision. The public demo uses one read/write transaction per save in IndexedDB. Its version upgrade preserves existing notes and prevents an older tab from overwriting new assignments. A blocked upgrade switches the tab to inspection only. The two builds share validation and transition rules.

No email, reminders or identities are involved. The report can show who is responsible by team. It cannot prove that a person completed the work. [Two-tab test](../tests/browser/followUp.spec.ts)

## Requests

The [Node service](../src/server/app.ts) answers `GET /api/health` without touching storage. `GET /api/ready` runs a read-only SQL check. A failed query or a one-second timeout returns 503. [Check an uncertain save](service.md#if-a-save-times-out) by reading the report before sending another decision.

Use `POST /graphql` for reads, `POST /api/policy-check` to compare deadlines and `POST /api/reviews` for new decisions. The [API walkthrough](api.md) uses a disposable session to read June, save a review, reproduce a conflict and complete the assignment. It includes [query validation](api.md#query-validation), [review errors](api.md#review-errors) and [HTTP errors](api.md#http-errors).

## Input contract

The [offline importer](../scripts/reconcile.ts) reads a [source array](evidence.md#source-array) of 1 to 1,000 fictional tickets. It loads one Riyadh month into a fresh in-memory database without demo tickets. The input must pass validation as a whole. On success, it writes a complete [evidence object](evidence.md#evidence-object) to standard output. [Rebuild the July example](evidence.md#build-a-fresh-export).

## Source comparison

A rate can survive a bad join. The [comparison tests](../tests/evidence/compare.test.mjs) swap the IDs of two tickets and change a timestamp by one millisecond without changing the summary. A total alone cannot detect either change.

The [two-file checker](../scripts/compare.mjs) validates the source and export separately before matching by ID. Missing and extra are relative to the source. A shared ID can have multiple changed fields but counts as a single changed ticket. Row order is irrelevant. Results list validated IDs and field names. They omit input paths and raw values. The browser compares two files in memory, with a 1 MB limit per file. Clearing them or switching modes discards the selection. [Browser tests](../tests/browser/source.spec.ts) cover replacing a file while a read is pending.

The [detail panel](../src/client/TracePanel.tsx) shows the original UTC instants, Riyadh time, elapsed duration and exact margin for a differing ID. Cancellation overrides the deadline. Durations can exceed 24 hours. The CLI only receives the comparison summary and differences. An explicit browser inspection keeps the differing rows in a temporary lookup by ID. Back closes the panel before leaving the comparison. The navigation entry records only that a panel opened. [Interaction tests](../tests/browser/trace.spec.ts) compare the three sample downloads byte for byte and check that locally selected files never become download links.

The [shorter export](../examples/july-missing-midnight.json) comes from running the same SQL on a July input without `T-2607-001`. Both exports pass independent verification. Only one matches the supplied source. The [SQL regression](../tests/server/reconcile.test.ts) rebuilds both examples. The [CLI](../scripts/compare-files.mjs) distinguishes a difference from an invalid input through its [exit codes](evidence.md#exit-codes).

## Independent replay

The [July export](../examples/july-report.json) is generated from the [July input](../examples/july.json) by the same SQL path as a local import. A [regression test](../tests/server/reconcile.test.ts) compares the entire output. The [browser checker](https://swonyu.github.io/sla-review/verify.html) and the [command-line checker](../scripts/verify.mjs) run the same dependency-free calculation against this file. The calculation derives the Riyadh reporting month from each closing timestamp, compares durations in whole microseconds, rounds positive rational numbers half up to one decimal place and tests the target before rounding.

Both file readers require valid UTF-8 and reject repeated field names. The [syntax check](../scripts/audit.mjs) counts fields outside JSON strings after schema validation. It checks source digits too. Otherwise `JSON.parse` could silently turn `60.000000000000001` into an integer. This check relies on these schemas having only whole numbers and rates to tenths. For files use `verifyBytes`. The object API cannot recover a duplicate name or discarded precision after a caller has parsed the JSON.

The [July case](../src/client/incident.ts) tests the reporting boundary without reading a user file. The browser and [MongoDB replay](../integrations/mongodb/README.md) use the same [two control records](../scripts/july-fixture.ts), one millisecond before July and exactly at the start of August in Riyadh. The upper bound is exclusive. A UTC month returns eleven rows spanning two local months, so the browser withholds the rate. It verifies a candidate against the complete export and checks that export against the untouched source before calling the result a match. [Unit tests](../tests/server/incident.test.ts) cover membership. [Browser tests](../tests/browser/incident.spec.ts) cover navigation, offline downloads and the original result after each experiment.

The checker uses an explicit field list. Unexpected fields, invalid outcomes or a changed total fail the check. The page’s content security policy disallows fetch requests. [Browser tests](../tests/browser/verify.spec.ts) download actual monthly exports, disconnect the browser and check those files locally. They also cover malformed and oversized files, keyboard focus in Arabic and English, and returning to the example while a file read is pending. A matching file can still be incomplete or fabricated. Authenticity needs a trusted upstream snapshot or signature.

## Restoring a local copy

For a practice run, use `npm run -s drill` after installing dependencies. The [drill](../scripts/drill.ts) works in a fresh temporary directory and removes it on completion or a handled interruption. A force quit can leave temporary sample files. It withholds a file **only from the test copy**.

1. Stop the server before copying the entire data directory. Keep the original intact. An exported report omits reviews and assignments and cannot restore them.
2. Restore the complete folder to a separate local path. Set `SLA_DATA_DIR` to that copy and start the same build. Starting a server can run migrations and seed missing sample IDs.
3. If startup reports a missing or empty `PG_VERSION` or `global/pg_control`, stop. Check the path and recopy from an intact backup. Never invent the missing file or initialize over a damaged store. The [startup check](../src/server/app.ts) catches these two partial copies. It cannot detect every damaged file or distinguish a newly created empty folder from an intended restore.
4. Compare the last recorded revision, decision, note and any assignment with a known checkpoint. Export the same month and compare its digest with the earlier file from the same build. A matching export alone says nothing about review history.
5. If any comparison fails, keep the suspect copy separate. Stop the server and return to the untouched original if it is known to be healthy. Otherwise leave the service stopped until an intact backup is available.

[Partial restore test](../tests/server/app.test.ts) · [Competing process test](../tests/server/ownership.test.ts) · [Review and assignment rollback](../tests/server/followUp.test.ts)

## Failure modes and limits

- **Data ownership.** A second process opening the same PGlite files could lose a review. The local server holds a SQLite exclusive lock on `.sla-review.sqlite` inside the resolved data directory before opening PostgreSQL. SQLite stores no tickets. Keep that file in place while the app runs. Some Node versions print an experimental SQLite warning. The [ownership test](../tests/server/ownership.test.ts) checks a second process and a directory alias.
- **Storage.** Local mode retains all review revisions and shows the newest 20. The [static build](../scripts/demo.ts) starts from a clean in-memory database, embeds only the synthetic results, and keeps the last 20 decisions per month in that browser’s IndexedDB. There is no shared backend on GitHub Pages. Storage failures leave ticket inspection and export available. Use fictional notes only.
- **Trust.** The Node service binds to IPv4 loopback. It checks the host and browser origin. Local programs can still make requests. For a shared service, add authentication, authorization by organization, server-managed identities, a durable managed database, backups and access logs before accepting real records.
- **Scale.** The built-in sample has at most 100 rows per month. The table filters and paginates them in the browser. For large feeds, use a paginated snapshot with a stable identifier, a period index and an export tied to that same snapshot.

## Reproduce the static build

The [demo build](../scripts/demo.ts) replaces the client API module with [browser storage](../src/demo/browser.ts) at build time. It rejects sample reports with existing reviews or a nonzero revision. [Serve the static output](development.md#preview-the-static-demo) to try the result. Library and font notices ship in `assets/notices.txt`.
