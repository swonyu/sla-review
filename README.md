# SLA Review

[Open the demo](https://swonyu.github.io/sla-review/) · [العربية](README.ar.md) · [Run locally](#run-the-full-app) · [SQL and tests](docs/engineering.md) · [HTTP API](docs/api.md) · [Check files](docs/evidence.md)

I built SLA Review so a service team can check a monthly report against its agreement and show which tickets changed the result. The demo uses sample data and opens without an account.

**June’s report says 85%. Applying the service agreement gives 92.4%.** Both count the same 85 on-time resolutions. The report includes all 100 closed tickets. The agreement excludes eight cancellations, leaving 92 eligible tickets. At a 90% target, that changes the decision.

**[Can we shorten the deadline on June 16?](https://swonyu.github.io/sla-review/#policy/2026-06/90/55/exclude/2026-06-16)** Change 55 minutes to 54. One ticket changes the verdict. [Compare the SQL](src/server/proposal.ts) · [See the boundary test](tests/server/proposal.test.ts)

[Which assignment survived the restart?](docs/service.md) The check sends eight edits at once. The local service saves one.

[Check the quarter](https://swonyu.github.io/sla-review/#quarter/2026-Q2) · [Test a rule](https://swonyu.github.io/sla-review/#policy/2026-05) · [Investigate July](https://swonyu.github.io/sla-review/verify.html#incident) · [Check a file](https://swonyu.github.io/sla-review/verify.html) · [90,000 rows, one missing ticket](integrations/postgresql/README.md#can-90000-rows-hide-a-missing-ticket) · [Build and test results](https://github.com/swonyu/sla-review/actions/workflows/verify.yml)

[![June report with 85 on-time tickets, seven late and eight cancelled. Each square opens the underlying ticket.](docs/overview.png)](https://swonyu.github.io/sla-review/)

## Investigate the result

The demo runs in your browser with precomputed SQL results. Use **العربية** or **EN** to switch languages. The report starts in dark mode. The sun or moon changes the theme. The report and file checker remember both choices when browser storage is available.

1. Choose **8 cancelled tickets**. Open a ticket to see why it was excluded. Any count under the grid opens the matching records.
2. In **Ticket log**, select **All** and search for `T-2606-001`. It closed at 21:00 UTC on May 31, midnight on June 1 in Riyadh. Exactly 60 minutes elapsed. It counts as on time in June. [SQL rules](src/server/database.ts#L34-L64)
3. Choose **Compare months**. May still misses the target after the correction. All eight April tickets were cancelled, so April has no rate or verdict.
4. Choose **Export evidence**. You get the whole month, even when the log is filtered. Notes and assignments stay out of the file.

Use the arrow keys to move through the grid, Enter to open a ticket and Escape to close it. On a phone, open the menu to jump to the log. [Arabic on a phone](docs/mobile-ar.png) · [Month comparison](docs/compare.png)

## A shorter deadline halfway through the month

In this example, the client proposes 55 minutes for tickets opened from midnight June 16 in Riyadh. Do we still meet 90%? [Open the proposal](https://swonyu.github.io/sla-review/#policy/2026-06/90/55/exclude/2026-06-16) and try three settings on the same June closures.

| Deadline | Tickets on time | Rate | Decision |
| --- | ---: | ---: | --- |
| 55 minutes from June 16 | 83 of 92 | 90.2% | Met |
| 54 minutes from June 16 | 82 of 92 | 89.1% | Missed |
| 55 minutes for all tickets | 80 of 92 | 87.0% | Missed |

At 55 minutes, 45 tickets use the new limit and 47 keep their original deadlines. Only `T-2606-092` and `T-2606-098` change from on time to late. Select **All tickets** to see how backdating the change would affect the result. The eight cancellations stay excluded.

**Download rule brief** saves the proposal in English and Arabic. The published example calculates the result in your browser. The [local app](#run-the-full-app) also runs an [independent SQL check](docs/api.md#check-a-proposed-deadline) before download. A mismatch stops the download. Neither version changes a review or sends anyone a message.

To check the example without starting a server, run these commands from the repository root with [Node.js and npm](#run-the-full-app). The tests use an in-memory database. They compare the browser calculation with SQL for all 91 days in the sample quarter, with cancellations included and excluded.

```sh
npm ci
npm run test:policy
```

## June passed. Did the quarter?

[Open Q2](https://swonyu.github.io/sla-review/#quarter/2026-Q2) and expand **What would it take to reach the target?** The team resolved **115 of 128** eligible tickets on time, or **89.8%**. June contributes 92 eligible tickets, May 36 and April none. Averaging percentages would give May as much weight as June.

Resolving one late ticket in time would have been enough (116 of 128). Adding a new on-time ticket also increases the total (116 of 129). It would take two new tickets (117 of 130) to reach 90%. [Quarter calculation](src/server/quarters.ts)

## How far did May miss?

[Open May’s simulation](https://swonyu.github.io/sla-review/#policy/2026-05). The team closed 30 of 36 eligible tickets within an hour. It needed 33 to reach 90%. The closest misses ran **1, 6 and 11 minutes** over the limit.

Choose **Try 71 min** to see 33 of 36, or **91.7%**. Set 70 minutes and only 32 qualify. **Copy rule link** shares the sample month, target, limit and treatment of cancellations. The tickets, reviews and export stay unchanged.

## Who checks a disputed result?

In June, choose **Record review**. If the month already has a decision but no open assignment, use **Review history → Add review**. Choose **Assign to a team**. Pick **Reporting**, **Check cancellation exclusions** and a due date. Enter a fictional note and choose **Save assignment**. Close the history to see the team, task and due date on the report. No one receives a message.

To try a conflict with an open assignment, open June in two tabs in the same browser. In both, choose **Review history → Update follow-up → Revise assignment**. Enter a different note in each tab (3 to 500 characters). Choose **Save assignment** in the first tab, then in the second. In the second tab, choose **Load latest review**. Your draft stays in place. Check the newer review before choosing **Revise assignment** again or **Mark follow-up complete** to record the outcome.

[Two-tab walkthrough](docs/development.md#recover-a-draft-after-a-conflict) · [API example](docs/api.md#save-and-complete-a-review)

The demo keeps the latest 20 reviews per month in this browser. The local service retains all revisions in its database. The two histories are separate.

## Print the month

Choose **Print** beside **Export evidence** and select your browser’s PDF option. The [brief](src/client/MonthlyBrief.tsx) shows the original result and the closest missed deadlines in Riyadh time. April lists the cancellations. The white printout omits searches, simulated rules and review notes. [Check the text copied from a PDF](docs/development.md#check-the-printed-text).

## What if the report leaves out a ticket?

[Investigate July](https://swonyu.github.io/sla-review/verify.html#incident). The export shows **8 of 9 on time (88.9%)**. The source shows **9 of 10 (90.0%)**. Inspect `T-2607-001`. It closed exactly on its deadline at midnight on July 1 in Riyadh.

Excluding midnight reproduces the gap. Using UTC gives the right count but swaps in an August ticket. Including midnight in Riyadh restores all 11 records. Download the bilingual handover or print the result. The [cutoff test](src/client/incident.ts) cannot establish which query ran.

[Compare the files](https://swonyu.github.io/sla-review/verify.html#source) with **Omit midnight ticket** and **Restore ticket**. Or run both checks from the repository root with Node.js alone.

```sh
node scripts/compare-files.mjs examples/july.json examples/july-report.json
node scripts/compare-files.mjs examples/july.json examples/july-missing-midnight.json
```

The first exits 0. The second prints `Missing from export T-2607-001` and exits 1. Invalid input exits 2. [File formats and exit codes](docs/evidence.md)

## Check the calculation

[Open the checker](https://swonyu.github.io/sla-review/verify.html) and choose **Subtract 1 ms**. Ticket `T-2607-003` now closes exactly on its deadline, but the file still says late. Choose **Restore original** or **Choose JSON file** to check the June export. Files up to 1 MB are read in memory without uploading or saving a copy.

```sh
node scripts/verify.mjs examples/july-report.json
```

The [verifier](scripts/verify.mjs) recalculates outcomes and totals. Both July exports pass this check. Only one matches the supplied source. [Follow the missing record](docs/evidence.md#find-the-missing-ticket)

### Would one microsecond change the decision?

Two tickets opened together. One closed exactly an hour later. The second took one extra microsecond. A JavaScript date makes them look identical. The [database reader](src/server/database.ts) preserves that final digit, and the [independent checker](scripts/audit.mjs) calculates the deadline from the two timestamps. The second ticket needs a 61-minute limit to pass a whole-minute policy.

After installing dependencies, run `node --import tsx --test tests/server/report-integrity.test.ts`. The [test](tests/server/report-integrity.test.ts) also drops the last three digits, reverses the order and changes the reported duration in separate replies. The client rejects all three. [See the fix and its checks](https://github.com/swonyu/sla-review/pull/9).

When two tickets close at exactly the same instant, PostgreSQL sorts their IDs by UTF-8 bytes. The client checks the same order so the report stays consistent across database locales. The test swaps the tied tickets and checks that the client rejects the reply.

## Run the full app

Use Node.js 22.24.0 or 26.15.1 with npm. Start in the repository root.

```sh
npm ci
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). The Node service runs PostgreSQL in the same process and stores its data in `.data/`. No separate database installation, account or key is needed. [Configuration and troubleshooting](docs/development.md) · [GraphQL and REST examples](docs/api.md)

## Try a different dataset

After `npm ci`, build a new report from the [July input](examples/july.json) in a separate in-memory database.

```sh
npm run -s reconcile examples/july.json > july-evidence.json
node scripts/verify.mjs july-evidence.json
```

Expect **9 of 10 eligible, exactly 90%**. [Input contract](docs/engineering.md#input-contract) · [Change the source by one millisecond](docs/evidence.md#build-a-fresh-export)

## Can a restore lose a review?

A matching export tells you nothing about review history. Run `npm run -s drill` after installation. The [drill](scripts/drill.ts) rejects an incomplete copy, then checks the restored review, assignment and June export separately. It uses a temporary store. [Recovery steps and limits](docs/engineering.md#restoring-a-local-copy)

## What changes as the archive grows?

June still contains 100 tickets in an archive of 120,148. Sharing one SQL aggregation and indexing closure time reduced the median [GraphQL read](docs/performance.md) from **200.4 ms to 44.6 ms** in a local benchmark. A [separate save benchmark](docs/review-writes.md) measured the cost of checking eligibility. Both used synthetic data in memory and excluded HTTP and browser work.

## Inspect the implementation

Run `npm test` for server and evidence checks. [Install Playwright browsers and run the full check](docs/development.md#run-the-checks) for both builds, the restore drill and English and Arabic browser journeys.

[Code and tests by question](docs/engineering.md#code-and-tests) · [PostgreSQL concurrency](integrations/postgresql/README.md) · [MongoDB replay](integrations/mongodb/README.md)
