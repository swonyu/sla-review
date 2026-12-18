# Run and test SLA Review

[English walkthrough](../README.md) · [الدليل العربي](../README.ar.md) · [How the calculation works](engineering.md) · [HTTP API](api.md) · [Evidence files](evidence.md)

## Choose a starting point

| What you want to do | What you need |
| --- | --- |
| Inspect [June](https://swonyu.github.io/sla-review/), try [May at 71 minutes](https://swonyu.github.io/sla-review/#policy/2026-05/90/71/exclude) or [check files](https://swonyu.github.io/sla-review/verify.html#source) | A browser with JavaScript enabled. No installation or account. |
| [Verify or compare files](evidence.md#run-the-checks-from-a-terminal) or recalculate the [recorded read times](performance.md#check-the-evidence) | The repository files and Node.js. No package install. |
| Run the HTTP service, generate a report from a source file or test the SQL | Node.js and npm. PGlite runs PostgreSQL inside Node. No database server or API key. |
| Run browser tests or exercise a native database | See [test prerequisites](#run-the-checks). Each extra tool applies only to its own checks. |

## Start the service

Use Node.js **22.24.0** or **26.15.1**, the versions in [Verify](../.github/workflows/verify.yml). The [package](../package.json) declares a minimum of 22.14. If you already have the source, start in the repository root and skip the first two lines.

```sh
git clone https://github.com/swonyu/sla-review.git
cd sla-review
npm ci
npm start
```

`npm start` typechecks the project, compiles the server, builds both HTML pages and starts the local service. Open the printed address, normally [http://127.0.0.1:4173](http://127.0.0.1:4173). June should show 85 on time, seven late and eight cancelled. For the [curl examples](api.md#start-a-disposable-session), set `base` in a second terminal and [read June](api.md#read-june).

Stop with Ctrl+C and let the process exit before copying its files. To restart an unchanged build, use `npm run serve`. After changing source, run `npm start` again to rebuild.

| Setting | Default | How to change it |
| --- | --- | --- |
| `PORT` | `4173` | Use one to five digits, 0 to 65535. Set 0 for an available port and use the address printed at startup. |
| `SLA_DATA_DIR` | `.data` in the working directory | Choose an empty directory on a local disk for a fresh store, a complete existing store to reopen it, or `memory://` for a disposable session. |

For example, in a POSIX shell, run a disposable instance alongside the persistent one after building.

```sh
PORT=0 SLA_DATA_DIR=memory:// npm run serve
```

A new port alone does **not** isolate the data. A second process cannot open the same store. Only the temporary session loses its reviews when it exits.

## Where state lives

| State | Local service | Static demo |
| --- | --- | --- |
| Tickets and results | SQL reads the embedded database. Startup seeds missing sample IDs. | [Build script](../scripts/demo.ts) computes a clean sample in memory. The bundle contains those results. |
| Saved reviews | All revisions in PostgreSQL. Clients of this service share them. The UI and API return the latest 20 per month. | [IndexedDB](../src/demo/browser.ts) keeps only the latest 20 per month in the current browser profile and origin. Clearing site data can remove them. |
| Unsubmitted drafts | In the current tab, by month. | Same. Reloading or closing the tab can lose them. |
| Language and theme | Browser preferences for this origin when storage is available. | Same. A different origin has its own preferences. |

There is no sync between Pages and the service. Use fictional notes only. Local callers can read and submit reviews without signing in. The [file checker](evidence.md) runs separately in the browser. Loading a file there never imports it into the dashboard.

### If a report fails to load

The [client](../src/client/reportValidation.ts) checks the selected month against the menu, quarter totals and scenarios. It checks ticket IDs for duplicates, closure order, Riyadh month, elapsed time and outcomes. The selected summary must agree with its tickets and review history. An inconsistent reply leaves the report unavailable. Choose **Try again** to repeat the read. During review recovery, **Load latest review** keeps your draft open if the read fails.

A ticket that took 60 minutes and one microsecond missed a 60-minute deadline. [Replay the case](../tests/server/report-integrity.test.ts) to see the API, policy simulator and independent export check agree. They compare whole microseconds. The server sends a fractional minute value for display, and the client rejects it if it disagrees with the timestamps beyond floating-point precision. These checks cannot detect a source omission when all returned rows and totals agree. [Compare the export with the source](evidence.md#find-the-missing-ticket) to check membership.

### Recover a draft after a conflict

1. Open June in two tabs before saving in either. Use the same browser profile and origin.
2. In both tabs, choose **Record review → Acknowledge the result**. If June already has a review but no open assignment, use **Review history → Add review → Acknowledge the result**.
3. Enter a different note in each tab (3 to 500 characters after trimming). Choose **Save review** in the first tab, then in the second. The second tab warns that a newer review exists.
4. In the second tab, choose **Load latest review**. Check the newer decision. Your note stays in place, but you need to choose a decision again before saving. If the reply never arrived, [check which review was saved](service.md#if-a-save-times-out) before making another edit.

**If an assignment is open**, use **Review history → Update follow-up → Revise assignment** in both tabs at step 2. Keep the existing assignment details, enter different notes and choose **Save assignment** in the same order. Loading the latest review keeps your note and any assignment fields you edited. Check the latest assignment before revising or completing it. Reloading the page can lose the draft.

Closing the panel keeps a draft available under **Resume review** while the page stays open. If the static demo becomes read-only, choose **View draft** in its month to copy your note and assignment details before you reload or close the tab. [Two-tab test](../tests/browser/followUp.spec.ts) · [HTTP conflict example](api.md#save-and-complete-a-review)

## Preview the static demo

After `npm ci`, build the demo. This example uses Python 3 with the standard HTTP server. Any local static server rooted at `dist/demo` works.

```sh
npm run build:demo
python3 -m http.server 4174 -b 127.0.0.1 -d dist/demo
```

Open [the report](http://127.0.0.1:4174/) and [file checker](http://127.0.0.1:4174/verify.html). The demo uses relative asset paths and a [browser storage adapter](../src/demo/browser.ts). Serving `dist/client` this way leaves the dashboard without its Node API. Only serve `dist/demo` for the static preview.

## Run the checks

After `npm ci`, run `npm test` for the [server tests](../tests/server) and [evidence checks](../tests/evidence). To include both builds, the restore drill and the browser journeys, install the matching Playwright browsers and run the full root check.

```sh
npx playwright install chromium webkit firefox
npm run check
```

| Command | Scope |
| --- | --- |
| `npm run typecheck` | TypeScript checks for app, scripts, tests and root configuration. The two integrations have their own configs. |
| `npm run format:check` | Prettier checks the paths listed in [package.json](../package.json). This runs separately from `check`. |
| `npm run build` | Typecheck, compile to `dist/server` and `dist/shared`, and build the local UI into `dist/client`. |
| `npm run check:service` | [Race eight saves and restart the service](service.md) on temporary storage. Runs separately from `npm run check`. No build or browser needed. |
| `npm run -s drill` | Save a review, reject a stale edit, reject a partial copy and reopen the complete one. Uses a private temporary sample. [Recovery steps](engineering.md#restoring-a-local-copy). |
| `npm run test:browser` | Requires fresh `npm run build` and `npm run build:demo` outputs. The [harness](../tests/browser/builds.ts) starts its own loopback servers and blocks nonlocal requests. The demo must use GET only. |
| `npm run check` | Build, server and evidence tests, drill, demo build, then the [three Playwright projects](../playwright.config.ts). |

The [browser tests](../tests/browser) exercise English and Arabic, keyboard navigation, narrow windows, print styles, review conflicts and local file checks. Selected screens also run axe checks. Print emulation does not inspect every PDF layout or printer. Automated scans cover only the states exercised.

[GitHub Actions](https://github.com/swonyu/sla-review/actions/workflows/verify.yml) uses Ubuntu 24.04. On both Node versions, the [workflow](../.github/workflows/verify.yml) runs formatting, the service restart check, builds, server and evidence checks, the drill, both integration typechecks, MongoDB reader unit tests, native PostgreSQL concurrency and **Chromium** for both editions. Run the full root check locally for Firefox and WebKit too.

The separate **MongoDB to PostgreSQL (July replay)** job uses Node.js 26.15.1 and MongoDB 8.0.40. It checks the [query plan](../integrations/mongodb/README.md#read-the-query-plan) on synthetic data and compares the PGlite export with the [July report](../examples/july-report.json) byte for byte. A successful replay adds the document counts and SLA result to the run summary.

### Check the printed text

After `npm ci`, install Poppler (`poppler-utils` on Ubuntu) so `pdfinfo`, `pdffonts` and `pdftotext` are on your path. On macOS, install the Swift command line tools for the second read with PDFKit.

```sh
npx playwright install chromium
npm run build
npm run build:demo
npm run test:pdf
```

The [PDF check](../tests/pdf/check.mjs) runs separately from `npm run check`. Chromium prints the three monthly briefs and all three July cutoffs in Arabic and English on A4 and Letter. It tests the local app in dark mode and the static demo in light mode. It disconnects after loading July to check offline printing. CI uses Poppler. On macOS, [PDFKit](../tests/pdf/read.swift) also reads the same files.

April should say **عدد التذاكر المشمولة صفر** when copied. All eight tickets were cancelled, so the brief gives neither a rate nor a target decision. The check reads key phrases in the order returned by each reader, checks the IDs and rates, and requires one tagged page per file. It cannot check every viewer or printer.

### Optional database and performance checks

- [PostgreSQL concurrency](../integrations/postgresql/README.md) requires a non-root Unix account, `initdb` and `pg_ctl`. It uses separate connections to a temporary server on a private Unix socket. Compare the split read at `READ COMMITTED` with the stable snapshot at `REPEATABLE READ`. The test then races eight writers for one revision.
- [MongoDB replay](../integrations/mongodb/README.md) needs `mongod` on PATH only for the live test and replay. Those commands start their own temporary process on loopback. The reader unit tests use fixtures. The replay checks July against the reference export after PostgreSQL recalculates the report.
- [Report reads](performance.md) and [review saves](review-writes.md) have separate drivers and recorded samples. Their timings exclude the browser and HTTP. Neither the root check nor CI runs these benchmarks.

Install dependencies inside each integration as its guide describes. Neither integration changes the database used by `npm start`.

## Troubleshooting

| Symptom | Next step |
| --- | --- |
| Port already in use | With the existing build, run `PORT=0 SLA_DATA_DIR=memory:// npm run serve` for an independent session. |
| HTTP 403 | Use the printed `127.0.0.1` URL, including the actual port. The service checks the host and origin. [HTTP errors](api.md#http-errors). |
| Missing page or report fails to load | Check [health](http://127.0.0.1:4173/api/health) on the local service, then [database readiness](http://127.0.0.1:4173/api/ready). If both return 200, [query June](api.md#read-june). For a static preview, check the served directory instead. Once the service is available, choose **Try again**. |
| `SLA_DATA_DIR is in use` | Reuse the running service or choose a different store. Keep the lock file in place. |
| Missing or invalid `PG_VERSION` or `global/pg_control` | Stop and [restore a complete copy](engineering.md#restoring-a-local-copy). An empty directory starts a new sample. |
| **Read-only demo** | Copy any open draft first. Close older tabs that could block a storage upgrade, check site storage permissions and free space, then reload. The ticket grid and export still work. |
| Playwright cannot find a browser | Install the browsers for the locked Playwright version with the command above. Some Linux systems also need browser system libraries. |
| V8 stops at a WebAssembly check | A [run with Node.js 24.14.0 on Ubuntu](https://github.com/swonyu/sla-review/actions/runs/50123977402) hit this check. Use one of the CI versions and reinstall dependencies with `npm ci`. See [nodejs/node#66366](https://github.com/nodejs/node/issues/66366). |
