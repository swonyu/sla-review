# Local HTTP API

[Run locally](development.md) · [GraphQL schema](../src/server/api.ts) · [HTTP tests](../tests/server/app.test.ts) · [Evidence files](evidence.md)

Use this walkthrough to read June, assign a review, reproduce a stale write and close the assignment. The Node service runs SQL against fictional records. [GitHub Pages](https://swonyu.github.io/sla-review/) serves a static copy and has no API.

## Start a disposable session

Use Node.js 22.24.0 or 26.15.1 and npm. Run these commands in a POSIX shell from the repository root. This session starts at revision zero and loses its reviews on exit. Running plain `npm start` instead uses the persistent store in `.data/`.

```sh
npm ci
SLA_DATA_DIR=memory:// npm start
```

Keep the server running. In a second terminal, set `base` to the printed address. All the examples below use this variable and curl.

```sh
base=http://127.0.0.1:4173
curl -i "$base/api/health"
curl -i "$base/api/ready"
```

Health returns HTTP 200 with `{"ok":true}` when the HTTP handler responds, even if the database is busy. Readiness returns HTTP 200 with `{"ready":true}` when a read-only SQL check succeeds within one second.

The check looks for at most one row each in `outcomes`, `reviews` and `review_followups`. Empty tables are valid. It also checks the columns used for review eligibility in `tickets` and verifies that `quarter_totals` resolves without computing the totals. Readiness does not test writes or persistence. Use the June query below to check report data.

## Routes

| Method | Path | Successful response |
| --- | --- | --- |
| GET | `/` or `/index.html` | Monthly report HTML. The client then requests data over GraphQL. |
| GET | `/verify.html` | File checker HTML. [Single export](https://swonyu.github.io/sla-review/verify.html#export), [comparison](https://swonyu.github.io/sla-review/verify.html#source) and [incident](https://swonyu.github.io/sla-review/verify.html#incident) are browser views. |
| GET | `/assets/<name>` | One built file, including `/assets/notices.txt`. Use the names in the built HTML for hashed assets. |
| GET | `/api/health` | 200 with `{"ok":true}`. |
| GET | `/api/ready` | 200 with `{"ready":true}` after the [database check](../tests/server/readiness.test.ts). |
| POST | `/graphql` | 200 with the requested fields under `data`. |
| POST | `/api/policy-check` | 200 with the original counts, simulated totals and IDs whose outcomes would change. |
| POST | `/api/reviews` | 201 with the newly stored review. |

The [router](../src/server/app.ts) ignores the query string. URL fragments such as `#quarter/2026-Q2` stay in the browser. Static names under `assets/` must be flat and use a supported extension. The router also permits `/favicon.svg` if that file exists. The current build references a hashed SVG under `assets/`. The browser creates exports and prints briefs locally. There is no ticket upload, download or delete endpoint.

## Read June

```sh
curl -sS "$base/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"query Month($p: String!) { report(period: $p) { summary { period total onTime late cancelled eligible reportedPct adjustedPct meetsTarget revision } reviews { revision decision note followUp { team task dueOn } } } }","variables":{"p":"2026-06"}}'
```

A new session returns this result.

```json
{
  "data": {
    "report": {
      "summary": {
        "period": "2026-06",
        "total": 100,
        "onTime": 85,
        "late": 7,
        "cancelled": 8,
        "eligible": 92,
        "reportedPct": 85,
        "adjustedPct": 92.4,
        "meetsTarget": true,
        "revision": 0
      },
      "reviews": []
    }
  }
}
```

The [report query used by the UI](../src/client/api.ts) selects all three roots together. This shorter query checks quarter membership and the two ways of reaching the target.

```sh
curl -sS "$base/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ periods { period eligible meetsTarget } quarters { quarter periods onTime eligible adjustedPct targetPct meetsTarget recoveredNeeded additionalNeeded } }"}'
```

| Selection | What to expect |
| --- | --- |
| `periods` | Monthly summaries, newest first. April exists with zero eligible tickets. Its two percentages and target verdict are `null`. |
| `quarters` | Newest quarter first, month IDs within each quarter oldest first. Q2 has 115 of 128 on time. At 89.8%, it needs one late closure resolved on time or two additional on-time closures. See [quarter rules](engineering.md#comparing-a-quarter) for nullable results. |
| `report(period: String!)` | A summary, tickets and recent reviews. A string such as `"2026-13"` or an absent month such as `"2026-07"` returns HTTP 200 with `data.report` equal to `null`. July belongs to the separate [file exercise](evidence.md). |
| `report.tickets` | Full month, earliest closure first. When tickets close at the same instant, IDs follow UTF-8 byte order. UTC ticket times have three fractional digits, or six when the instant falls between milliseconds. `elapsedMinutes` may be fractional. Outcomes are `on_time`, `late` and `cancelled`. |
| `report.reviews` | Newest 20 revisions, descending. Read the current revision from `summary.revision`, even when the list is shorter than that number. A selected `followUp` field is `null` for a review without an assignment. |

### Query validation

Send a JSON object with a string `query` and optional object `variables`. Only those keys are accepted. One named or anonymous read operation may select multiple fields. The service validates the request before returning any rows.

```sh
curl -i "$base/graphql" -H 'Content-Type: application/json' \
  -d '{"query":"{ june: periods { period } }"}'
```

This alias produces HTTP 400 with `{"errors":[{"message":"Aliases and introspection are disabled."}]}`. The service returns just the first error.

| Rejected request | HTTP 400 message |
| --- | --- |
| Extra top-level keys such as `operationName`, missing query, batch array, or `variables` set to `null` or an array | `Expected a query and optional variables.` |
| Syntax error or more than 300 GraphQL tokens | `Invalid GraphQL syntax or too many tokens.` |
| No operation, multiple operations, a mutation or subscription | `Send a single read query.` |
| Aliases or fields beginning with `__`, including `__typename` | `Aliases and introspection are disabled.` |
| Unknown field, missing argument or invalid selection | First GraphQL schema validation message. See the [schema](../src/server/api.ts#L6-L70). |
| Missing or incorrectly typed required variable, such as numeric `202606` for `$p: String!` | `Invalid query variables.` |

## Save and complete a review

Start with the June response above. Only use revision 0 if that is what you just read. This request assigns a task to Reporting.

```sh
curl -i "$base/api/reviews" -H 'Content-Type: application/json' \
  -d '{"period":"2026-06","expectedRevision":0,"decision":"flagged","note":"Confirm that all eight cancellations are excluded.","followUp":{"team":"reporting","task":"exclusions","dueOn":"2026-07-10"}}'
```

1. Expect **201**. The JSON body gives `revision` 1, `decision`, the trimmed `note`, a server-generated UTC `createdAt` timestamp and the assignment in `followUp`. An ordinary review without an assignment omits `followUp` from this REST response.
2. Repeat the same command. Expect **409** with `{"error":"Review version mismatch. Reload before saving."}`. No second review appears.
3. [Read June again](#read-june). Check the latest note, decision and assignment. If the latest revision is still 1 and the assignment is unchanged, record its outcome.

```sh
curl -i "$base/api/reviews" -H 'Content-Type: application/json' \
  -d '{"period":"2026-06","expectedRevision":1,"decision":"acknowledged","followUp":"complete","note":"All eight cancellations match the source."}'
```

Expect **201** with revision 2. Completion copies the latest assignment details into the response and history. A new read shows revisions 2 then 1 and the same June rates. Replaying the original assignment against revision 0 still returns 409. Stop the disposable server with Ctrl+C when done.

The [web client](../src/client/api.ts) confirms a save only on **201** with exactly `revision`, `decision`, `note` and `createdAt`, plus `followUp` for an assignment or completion. It checks the next revision, the submitted decision and trimmed note, the UTC timestamp format and any assignment details. An extra field such as `error` leaves the save unconfirmed.

If the reply is lost or doesn’t match, the review may already be in the database. Keep the page open and choose **Load latest review**. This [checks the history](../tests/browser/receipt.spec.ts) without sending your draft again. If the history is incomplete or older than the revision on screen, the draft stays open and you can try loading it again.

### Submission fields

Send exactly four required fields and optionally `followUp`. The [parser](../src/server/submission.ts) checks shape before the [transaction](../src/server/database.ts#L223-L261) checks the month, revision and open assignment.

| Field | Accepted input |
| --- | --- |
| `period` | String `YYYY-MM`, month 01 to 12. A well-formed missing period, including year 0000, gives 404. |
| `expectedRevision` | JSON integer from 0 through 2147483647. Use the revision of **this month**. |
| `decision` | `acknowledged` or `flagged`. |
| `note` | String of 3 to 500 Unicode code points after trimming. Unpaired surrogates and control characters are rejected, except tabs, line feeds and carriage returns. |
| `followUp` | Omit when recording a plain decision. A flagged decision can carry a full assignment object. An acknowledged decision can carry the string `"complete"`. Explicit `null` is invalid. |

An assignment contains only `team` (`reporting`, `operations`, `quality`), `task` (`exclusions`, `deadlines`, `timestamps`) and `dueOn` (a valid Gregorian `YYYY-MM-DD` in years 0001 through 9999). The date has no time component. No message is sent.

### Review errors

Errors use `{"error":"…"}`. The following examples assume the three sample months and a valid request apart from the condition shown.

| Status | Example | What to do |
| --- | --- | --- |
| 400 | `"period":"2026-13"`, a two-character note, an extra field or a flagged completion | Correct the submission fields. |
| 404 | `"period":"2026-07"` | Choose an existing month from `periods`. |
| 409 | A second save at revision 0 after revision 1 was committed | Read the latest history, reconcile the draft and choose again. A stale revision takes precedence over eligibility and assignment state for an existing month. |
| 422 | April at revision 0 | No tickets qualify. A different decision cannot make the month reviewable. |
| 422 | Plain decision while an assignment is open | Send a complete replacement assignment with `flagged` or record completion with `acknowledged`. |
| 422 | `"followUp":"complete"` without an open assignment | Check the latest review. Only a flagged review with an assignment opens work. |

## Check a proposed deadline

With the local service running, ask whether June still passes if new tickets get 55 minutes from June 16. [The browser](../src/client/api.ts) sends only the period and settings. [The SQL query](../src/server/proposal.ts) reads source tickets in one statement. It accepts no client totals, notes or tickets.

```sh
curl -sS "$base/api/policy-check" -H 'Content-Type: application/json' \
  -d '{"period":"2026-06","policy":{"targetPct":90,"limitMinutes":55,"countCancelled":false,"effectiveOn":"2026-06-16"}}'
```

Expect 83 on time out of 92, 45 under the proposed limit and 47 under earlier limits. Only `T-2606-092` and `T-2606-098` change outcome. Remove `effectiveOn` to apply the same limit to all June closures and get 80 on time.

| Field | Accepted value |
| --- | --- |
| `period` | Reporting month in `YYYY-MM`, based on closing time in Riyadh. |
| `targetPct` | Whole percent from 1 to 100. The decision compares counts before rounding. |
| `limitMinutes` | Whole minutes from 1 to 1440, or `null` to keep every recorded deadline. |
| `countCancelled` | Boolean. True counts cancellations as misses for the whole month. |
| `effectiveOn` | Optional day in the selected month, `YYYY-MM-DD`. Requires a numerical limit. Openings at or after midnight in Riyadh use that limit. |

An invalid setting, unknown field or date outside the month returns 400. A valid month with no tickets returns 404. A month with only exclusions returns 200 with `rate` and `meetsTarget` set to `null`. The server echoes the month and rule. The browser checks these values, original and proposed counts, rate, verdict, affected and preserved counts, and the ordered list of changed IDs before saving the bilingual brief. A reply to an older setting cannot start a download. This route never writes a review.

## HTTP errors

These checks also cover malformed requests sent to GraphQL. HTTP errors use `{"error":"…"}`, distinct from the GraphQL `errors` array. A failed readiness check returns only `{"ready":false}`.

| Status | Trigger or recovery |
| --- | --- |
| 403 | Use IPv4 loopback with a single matching `Host` header, including the actual port unless it is 80. An `Origin`, if sent, must match the HTTP origin. A POST carrying `Sec-Fetch-Site` also needs `Origin`. The curl commands can omit both. |
| 405 | Wrong method. Check the `Allow` header. For example, `curl -i "$base/graphql"` returns `Allow: POST`. |
| 404 | Unknown GET path, missing asset or no report for the proposed month. Check the path and the build output. |
| 415 | Send each POST request as `Content-Type: application/json`. |
| 413 | Total request body exceeds 16 KiB (16,384 bytes). |
| 400 | Invalid UTF-8, JSON or policy settings. |
| 500 | Unexpected handler failure. Check readiness and read the latest review before retrying a write whose result is uncertain. |
| 503 | The readiness query failed or reached its deadline. Concurrent requests share one query. If it times out, readiness stays false until that query finishes and a fresh check succeeds. Retry after the service catches up. |

The service has no accounts, authentication or rate limiter. Another local program can call it. Keep the data fictional. [Storage and recovery](development.md#where-state-lives) · [Assignment rollback tests](../tests/server/followUp.test.ts)
