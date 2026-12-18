import type { Quarter, Report, Review, Submission, Summary } from '../shared/contract';
import { consistentReport, isTimestamp } from './reportValidation';
import { parseSubmission } from '../server/submission';
import { isFollowUp, resolveFollowUp } from '../shared/followUp';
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

async function post(path: string, body: unknown, expectedStatus: number) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (response.status !== expectedStatus) {
    throw Object.assign(new Error('Request failed'), { status: response.status });
  }
  return response.json();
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

function validHistory(rows: unknown, { revision, period }: Summary) {
  if (!Array.isArray(rows) || rows.length !== Math.min(revision, 20)) return false;
  return rows.every((row, index) => {
    // GraphQL selects followUp even when it is null. REST omits it for plain decisions.
    if (!isReview(row, revision - index) || row.followUp === undefined) return false;
    const { note, decision } = row;
    if (
      !parseSubmission({ period, expectedRevision: row.revision - 1, decision, note }) ||
      note !== note.trim()
    )
      return false;
    const previous = rows[index + 1];
    // The assignment for the oldest visible completion may be outside this window.
    if (!previous && row.revision > 1) return true;
    const open = previous?.decision === 'flagged' ? previous.followUp : null;
    if (row.decision === 'flagged') return !open || row.followUp !== null;
    return sameAssignment(row.followUp, open);
  });
}

export async function loadReport(
  period: string,
): Promise<{ periods: Summary[]; quarters: Quarter[]; report: Report }> {
  const { errors, data } = await post('/graphql', { query, variables: { period } }, 200);
  const report = data?.report;
  if (
    (errors !== undefined && (!Array.isArray(errors) || errors.length)) ||
    report?.summary?.period !== period ||
    !consistentReport(data.periods, data.quarters, report) ||
    !validHistory(report.reviews, report.summary)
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
