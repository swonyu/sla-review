import type { Quarter, Report, Review, Submission, Summary } from '../shared/contract';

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

async function post(path: string, body: unknown) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw Object.assign(new Error('Request failed'), { status: response.status });
  }
  return response.json();
}

export async function loadReport(
  period: string,
): Promise<{ periods: Summary[]; quarters: Quarter[]; report: Report }> {
  const { errors, data } = await post('/graphql', { query, variables: { period } });
  if (
    errors?.length ||
    !Array.isArray(data?.periods) ||
    !Array.isArray(data?.quarters) ||
    data.report?.summary?.period !== period
  ) {
    throw new Error('Report unavailable');
  }
  return data;
}

export async function saveReview(input: Submission): Promise<Review> {
  return post('/api/reviews', input);
}
