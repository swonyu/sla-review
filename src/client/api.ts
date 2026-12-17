import type { Quarter, Report, Review, Submission, Summary, Ticket } from '../shared/contract';
import { isCalendarDay, isFollowUp, resolveFollowUp } from '../shared/followUp';
export const browserOnly: boolean = false;

const summary =
  'period total onTime late cancelled eligible targetPct reportedPct adjustedPct meetsTarget revision';
const query = `query Investigation($period: String!) {
  periods { ${summary} }
  quarters {
    quarter periods total onTime late cancelled eligible adjustedPct targetPct meetsTarget
    recoveredNeeded additionalNeeded recoveredPct additionalPct oneAddedPct
  }
  report(period: $period) {
    summary { ${summary} }
    tickets { id openedAt closedAt limitMinutes elapsedMinutes cancelled outcome }
    reviews { revision decision note createdAt followUp { team task dueOn } }
  }
}`;

async function post(path: string, body: unknown, expectedStatus?: number) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok || (expectedStatus !== undefined && response.status !== expectedStatus)) {
    throw Object.assign(new Error('Request failed'), { status: response.status });
  }
  return response.json();
}

function isTimestamp(value: unknown) {
  return typeof value === 'string' && new Date(value).toJSON() === value;
}

function isMonth(value: unknown) {
  return typeof value === 'string' && isCalendarDay(value + '-01');
}

function isReview(value: unknown, revision: number): value is Review {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    row.revision === revision &&
    (row.decision === 'acknowledged' || row.decision === 'flagged') &&
    typeof row.note === 'string' &&
    isTimestamp(row.createdAt) &&
    (row.followUp == null || isFollowUp(row.followUp))
  );
}

function sameAssignment(a: Review['followUp'], b: Review['followUp']) {
  if (!a || !b) return a === b;
  return a.team === b.team && a.task === b.task && a.dueOn === b.dueOn;
}

function validHistory(rows: unknown, revision: number) {
  if (!Array.isArray(rows) || rows.length !== Math.min(revision, 20)) return false;
  return rows.every((row, index) => {
    // GraphQL selects followUp even when it is null. REST omits it for plain decisions.
    if (!isReview(row, revision - index) || row.followUp === undefined) return false;
    const previous = rows[index + 1];
    // The assignment for the oldest visible completion may be outside this window.
    if (!previous && row.revision > 1) return true;
    const open = previous?.decision === 'flagged' ? previous.followUp : null;
    if (row.decision === 'flagged') return !open || row.followUp !== null;
    return sameAssignment(row.followUp, open);
  });
}

function validTotals(row: Summary | Quarter) {
  return (
    [row.total, row.onTime, row.late, row.cancelled, row.eligible].every(Number.isSafeInteger) &&
    (row.adjustedPct === null || Number.isFinite(row.adjustedPct)) &&
    (row.meetsTarget === null || typeof row.meetsTarget === 'boolean')
  );
}

function validSummary(row: Summary) {
  return (
    isMonth(row?.period) &&
    validTotals(row) &&
    Number.isSafeInteger(row.revision) &&
    row.revision >= 0 &&
    Number.isSafeInteger(row.targetPct) &&
    (row.reportedPct === null || Number.isFinite(row.reportedPct))
  );
}

function validQuarter(row: Quarter) {
  return (
    Array.isArray(row?.periods) &&
    row.periods.length > 0 &&
    row.periods.every((period, index) => {
      if (!isMonth(period)) return false;
      const quarter = Math.ceil(Number(period.slice(5)) / 3);
      return (
        row.quarter === `${period.slice(0, 4)}-Q${quarter}` &&
        (index === 0 || period > row.periods[index - 1])
      );
    }) &&
    validTotals(row) &&
    [row.targetPct, row.recoveredNeeded, row.additionalNeeded].every(
      (value) => value === null || Number.isSafeInteger(value),
    ) &&
    [row.recoveredPct, row.additionalPct, row.oneAddedPct].every(
      (value) => value === null || Number.isFinite(value),
    )
  );
}

function validTicket(row: Ticket) {
  return (
    typeof row?.id === 'string' &&
    isTimestamp(row.openedAt) &&
    isTimestamp(row.closedAt) &&
    Number.isSafeInteger(row.limitMinutes) &&
    Number.isFinite(row.elapsedMinutes) &&
    typeof row.cancelled === 'boolean' &&
    (row.outcome === 'on_time' || row.outcome === 'late' || row.outcome === 'cancelled')
  );
}

export async function loadReport(
  period: string,
): Promise<{ periods: Summary[]; quarters: Quarter[]; report: Report }> {
  const { errors, data } = await post('/graphql', { query, variables: { period } });
  const report = data?.report;
  if (
    errors?.length ||
    !Array.isArray(data?.periods) ||
    !data.periods.every(validSummary) ||
    !Array.isArray(data?.quarters) ||
    !data.quarters.every(validQuarter) ||
    !data.quarters.some((item: Quarter) => item.periods.includes(period)) ||
    report?.summary?.period !== period ||
    !validSummary(report.summary) ||
    !Array.isArray(report.tickets) ||
    report.tickets.length !== report.summary.total ||
    !report.tickets.every(validTicket) ||
    !validHistory(report.reviews, report.summary.revision) ||
    data.periods.find((item: Summary) => item.period === period)?.revision !==
      report.summary.revision
  ) {
    throw new Error('Report unavailable');
  }
  return data;
}

export async function saveReview(input: Submission, latest?: Review): Promise<Review> {
  const review: unknown = await post('/api/reviews', input, 201);
  // Completion sends only "complete". The server copies the open assignment into the review.
  const expected = resolveFollowUp(latest, input);
  if (
    expected === 'invalid' ||
    !isReview(review, input.expectedRevision + 1) ||
    Object.keys(review).length !== (expected ? 5 : 4) ||
    review.decision !== input.decision ||
    review.note !== input.note.trim() ||
    !sameAssignment(review.followUp, expected)
  ) {
    throw new Error('Could not confirm review');
  }
  return review;
}
