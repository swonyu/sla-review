import { instantMicros, percent, periodOf, ticketTiming } from '../../scripts/audit.mjs';
import type { Quarter, Report, Summary } from '../shared/contract';
import { isCalendarDay } from '../shared/followUp';

export function isTimestamp(value: unknown) {
  return typeof value === 'string' && new Date(value).toJSON() === value;
}

function count(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}

function validMonth(row: Summary) {
  if (typeof row?.period !== 'string' || !isCalendarDay(row.period + '-01')) return false;
  const { total, eligible, cancelled, onTime, late, targetPct, revision } = row;
  return (
    [total, eligible, cancelled, onTime, late, revision].every(count) &&
    total > 0 &&
    total === eligible + cancelled &&
    eligible === onTime + late &&
    Number.isInteger(targetPct) &&
    targetPct >= 1 &&
    targetPct <= 100 &&
    row.reportedPct === (eligible ? percent(onTime, total) : null) &&
    row.adjustedPct === (eligible ? percent(onTime, eligible) : null) &&
    row.meetsTarget === (eligible ? 100 * onTime >= targetPct * eligible : null)
  );
}

function validTickets({ summary, tickets }: Report) {
  if (!Array.isArray(tickets) || tickets.length !== summary.total) return false;
  const ids = new Set<string>();
  let lastClose: bigint | undefined;
  let lastId = '';
  let onTime = 0;
  let cancelled = 0;
  for (const ticket of tickets) {
    if (
      typeof ticket?.id !== 'string' ||
      !ticket.id.trim() ||
      ids.has(ticket.id) ||
      !count(ticket.limitMinutes) ||
      ticket.limitMinutes === 0 ||
      !Number.isFinite(ticket.elapsedMinutes) ||
      ticket.elapsedMinutes < 0 ||
      typeof ticket.cancelled !== 'boolean'
    )
      return false;
    ids.add(ticket.id);
    const opened = instantMicros(ticket.openedAt);
    const closed = instantMicros(ticket.closedAt);
    if (
      opened === null ||
      closed === null ||
      closed < opened ||
      (lastClose !== undefined && closed < lastClose) ||
      (closed === lastClose && !idBefore(lastId, ticket.id)) ||
      periodOf(Number(closed / 1000n) - (closed % 1000n < 0n ? 1 : 0)) !== summary.period
    )
      return false;
    lastClose = closed;
    lastId = ticket.id;
    const timing = ticketTiming(opened, closed, ticket.limitMinutes, ticket.cancelled);
    // GraphQL Float is an approximation. Only the exact timestamps decide lateness.
    const expected = Number(closed - opened) / 60_000_000;
    if (
      timing.outcome !== ticket.outcome ||
      Math.abs(expected - ticket.elapsedMinutes) > Number.EPSILON * Math.max(1, expected) * 2
    )
      return false;
    if (ticket.cancelled) cancelled++;
    else if (ticket.outcome === 'on_time') onTime++;
  }
  return onTime === summary.onTime && cancelled === summary.cancelled;
}

function validQuarter(row: Quarter, months: Summary[]) {
  if (
    !Array.isArray(row.periods) ||
    row.periods.length !== months.length ||
    !months.every((month, index) => month.period === row.periods[months.length - 1 - index])
  )
    return false;
  for (const key of ['total', 'eligible', 'onTime', 'late', 'cancelled'] as const) {
    if (row[key] !== months.reduce((sum, month) => sum + month[key], 0)) return false;
  }

  const { eligible, onTime, targetPct } = row;
  const complete = months.length === 3;
  const common = complete && months.every((month) => month.targetPct === months[0].targetPct);
  if (
    targetPct !== (common ? months[0].targetPct : null) ||
    row.adjustedPct !== (complete && eligible ? percent(onTime, eligible) : null)
  )
    return false;
  if (!eligible || targetPct === null) {
    return (
      row.meetsTarget === null &&
      row.recoveredNeeded === null &&
      row.additionalNeeded === null &&
      row.recoveredPct === null &&
      row.additionalPct === null &&
      row.oneAddedPct === null
    );
  }

  // Check that each SQL scenario reaches the benchmark and one fewer would miss.
  const meets = (successes: number, total: number) => successes * 100 >= total * targetPct;
  const met = meets(onTime, eligible);
  function minimal(n: number | null, rate: number | null, adding: boolean) {
    if (adding && !met && targetPct === 100) return n === null && rate === null;
    if (n === null || !count(n)) return false;
    const total = eligible + (adding ? n : 0);
    return (
      rate === percent(onTime + n, total) &&
      meets(onTime + n, total) &&
      (n === 0 || !meets(onTime + n - 1, total - (adding ? 1 : 0)))
    );
  }
  return (
    row.meetsTarget === met &&
    row.oneAddedPct === percent(onTime + 1, eligible + 1) &&
    minimal(row.recoveredNeeded, row.recoveredPct, false) &&
    minimal(row.additionalNeeded, row.additionalPct, true)
  );
}

// A single GraphQL transaction returns these three views. A failed cross-check
// must take the same retry path as an incomplete response, before any view opens.
export function consistentReport(periods: Summary[], quarters: Quarter[], report: Report) {
  if (!Array.isArray(periods) || !Array.isArray(quarters)) return false;
  const groups = new Map<string, Summary[]>();
  for (const [index, month] of periods.entries()) {
    if (!validMonth(month) || (index && month.period >= periods[index - 1].period)) return false;
    const quarter = month.period.slice(0, 4) + '-Q' + Math.ceil(Number(month.period.slice(5)) / 3);
    const members = groups.get(quarter) ?? [];
    members.push(month);
    groups.set(quarter, members);
  }
  const selected = periods.find((month) => month.period === report.summary.period);
  if (
    !selected ||
    !Object.entries(selected).every(
      ([key, value]) => report.summary[key as keyof Summary] === value,
    )
  )
    return false;
  return (
    groups.size === quarters.length &&
    [...groups].every(
      ([key, months], index) =>
        quarters[index]?.quarter === key && validQuarter(quarters[index], months),
    ) &&
    validTickets(report)
  );
}

// PostgreSQL's C collation compares the bytes of UTF-8 ticket IDs.
const utf8 = new TextEncoder();
function idBefore(left: string, right: string) {
  const a = utf8.encode(left);
  const b = utf8.encode(right);
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] < b[i];
  }
  return a.length < b.length;
}
