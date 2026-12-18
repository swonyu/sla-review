# Check an export against the source

[Single export](https://swonyu.github.io/sla-review/verify.html) · [Compare files](https://swonyu.github.io/sla-review/verify.html#source) · [July incident](https://swonyu.github.io/sla-review/verify.html#incident) · [العربية](../README.ar.md)

Two July exports pass verification. One says the team met its target. The other says it missed. To decide which one agrees with the source, check the tickets by ID.

## Find the missing ticket

Open [Compare files](https://swonyu.github.io/sla-review/verify.html#source). The example starts with 11 matching records. Select **Omit midnight ticket**, then open `T-2607-001`. The source has a record and the export has none. **Restore ticket** switches back to the complete example.

The ticket opened at `2026-06-30T20:00:00.000Z` and closed at `2026-06-30T21:00:00.000Z`. In Riyadh that was 23:00 on June 30 to 00:00 on July 1. The closing date puts it in July. Exactly 60 minutes elapsed, so it met the 60-minute limit.

| File | Closed | Cancelled | On time / eligible | Decision at 90% |
| --- | ---: | ---: | ---: | --- |
| [Source](../examples/july.json) and [complete export](../examples/july-report.json) | 11 | 1 | 9 / 10 | Met, 90.0% |
| [Short export](../examples/july-missing-midnight.json) | 10 | 1 | 8 / 9 | Missed, 88.9% |

In the [incident](https://swonyu.github.io/sla-review/verify.html#incident), try **July in UTC**. It still returns 11 rows, but it drops `T-2607-001` and includes August’s `T-2608-001`. The checker withholds the rate because the records span two Riyadh months. Choose **Include midnight in Riyadh** and open **Exact UTC filter**. The start is inclusive and the end is exclusive.

```text
closedAt >= 2026-06-30T21:00:00.000Z AND closedAt < 2026-07-31T21:00:00.000Z
```

The replacement now matches all 11 records. **Download handover** saves the original discrepancy and the selected test in English and Arabic. The exercise can reproduce the omission. The files alone cannot tell you which query originally ran.

## Run the checks from a terminal

Run these from the repository root with Node.js 22.24.0 or 26.15.1. Neither check needs npm packages, a database or a running server.

```sh
node scripts/verify.mjs examples/july-report.json
node scripts/verify.mjs examples/july-missing-midnight.json
node scripts/compare-files.mjs examples/july.json examples/july-report.json
```

Both single-file checks exit 0. Each export agrees with its own tickets. The comparison also exits 0 and prints `Match · 11 unchanged`. Now use the shorter export. This command deliberately exits **1**.

```sh
node scripts/compare-files.mjs examples/july.json examples/july-missing-midnight.json
```

```text
Source 2026-07 · 11 total · 1 cancelled · 9/10 = 90% · target met
Export 2026-07 · 10 total · 1 cancelled · 8/9 ≈ 88.9% · target missed
Mismatch · 10 unchanged
Missing from export T-2607-001
```

### Exit codes

| Command | 0 | 1 | 2 |
| --- | --- | --- | --- |
| [`node scripts/verify.mjs EXPORT`](../scripts/verify.mjs) | Internally consistent export, even if it missed its target | Usage error, unreadable or invalid export | Unused |
| [`node scripts/compare-files.mjs SOURCE EXPORT`](../scripts/compare-files.mjs) | All IDs and fields match | Both files are valid and their records differ | Usage error, unreadable file or invalid input |
| [`npm run -s reconcile SOURCE`](../scripts/reconcile.ts) | Complete evidence JSON on standard output | Usage, read, validation or calculation error | Unused |

The tools write results to standard output and diagnostics to standard error. For example, passing `examples/july.json` to the single-file checker fails with 1 because it is a source array. Reversing the two comparison arguments fails with 2. Neither case describes a missing ticket.

## Build a fresh export

Install packages once with `npm ci`. The importer runs the [report SQL](../src/server/database.ts) in a fresh in-memory database without the dashboard sample. It leaves the local application and its review history alone.

```sh
npm run -s reconcile examples/july.json > july-evidence.json &&
  node scripts/verify.mjs july-evidence.json &&
  node scripts/compare-files.mjs examples/july.json july-evidence.json
```

Pick a new output name if you need to keep an earlier file. The shell opens the destination before the importer validates the source. An invalid input leaves standard output empty. Never redirect to the source file.

To test the deadline, make a copy of the **source** and change `T-2607-003` from `10:30:00.001Z` to `10:30:00.000Z`. Rebuild from that copy. The result is 10 of 10 on time. Compare it with the original source and the tool reports `Changed T-2607-003 closedAt`. Changing only the **export** leaves its recorded outcome stale. Try [Subtract 1 ms](https://swonyu.github.io/sla-review/verify.html) to see the error.

## File formats

Use one regular UTF-8 JSON file per input, at most **1,000,000 bytes each**, with 1 to 1,000 tickets in one Riyadh closing month. Fields are case-sensitive. Duplicate names, extra fields and duplicate IDs are rejected. Use fictional records only.

### Source array

This single-ticket file is valid on its own.

```json
[
  {
    "id": "T-2607-001",
    "openedAt": "2026-06-30T20:00:00.000Z",
    "closedAt": "2026-06-30T21:00:00.000Z",
    "limitMinutes": 60,
    "cancelled": false
  }
]
```

- `id` uses `T-YYMM-NNN`. The year and month match the closure in Riyadh. The suffix is three digits.
- `openedAt` and `closedAt` are UTC timestamps with a trailing `Z`. Use three fractional digits, or six if a timestamp falls between milliseconds. Write `.123Z` for an exact millisecond and `.123001Z` for one microsecond later. The reader rejects `.123000Z` to keep one spelling per instant. Older readers that require three digits will reject the finer timestamps. Both UTC years and the Riyadh closure year must fall in 2000 through 2099. Closing can equal opening or come later.
- `limitMinutes` is a whole number from 1 through 1,440. `cancelled` is a JSON boolean. Cancellation takes priority over the time limit.

### Evidence object

The [complete example](../examples/july-report.json) shows all four required fields of [the export format](../src/client/evidence.ts).

| Field | Contents |
| --- | --- |
| `format` | The string `sla-review/v1`. |
| `rule` | The exact four values below. |
| `summary` | `period`, `total`, `onTime`, `late`, `cancelled`, `eligible`, `targetPct`, `reportedPct`, `adjustedPct`, `meetsTarget`. The target is 90. Both percentages and the verdict are `null` when no tickets qualify. |
| `tickets` | Source rows plus `outcome` equal to `on_time`, `late` or `cancelled`. |

```json
{
  "timeZone": "Asia/Riyadh",
  "periodBy": "closedAt",
  "exclude": "cancelled",
  "onTimeIf": "closedAt - openedAt <= limitMinutes * 60000"
}
```

Rates use at most one decimal place. The [calculation](engineering.md#the-rule) checks the target before rounding. An export omits elapsed minutes, review revisions, notes and assignments. It cannot restore the database.

## Check your own sample files

In the browser, choose **Compare files → Choose files**. Use **Choose source** for the array and **Choose export** for the evidence object. Selecting **Clear files** or switching checks discards the selection. Files stay in memory on the device. The [checker page](../verify.html) disables network connections. Load it before going offline.

The [comparison](../scripts/compare.mjs) validates both files first. Row order does not matter. A missing ID exists only in the source. An extra ID exists only in the export. For a shared ID, any difference in opening time, closing time, limit or cancellation status counts as one changed ticket. A match establishes agreement with the supplied source. It cannot establish who produced that source or whether the source is complete.

For an automated check, pass raw `Uint8Array` bytes to [`verifyBytes`](../scripts/audit.d.mts) or [`compareBytes`](../scripts/compare.d.mts). A validation failure throws `EvidenceError` with a code and, when available, a validated ticket ID. `ComparisonError` also identifies the failing side as `source` or `evidence`. Use `inspectBytes` if you need to look up both sides of a difference. The [trace tests](../tests/evidence/trace.test.mjs) cover missing rows and margins as small as one millisecond.
