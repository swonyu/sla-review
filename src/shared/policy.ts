import { isCalendarDay } from './followUp.js';
import { instantMicros, ticketTiming } from '../../scripts/audit.mjs';
import type { Ticket } from './contract.js';

export interface Policy {
  targetPct: number;
  limitMinutes: number | null; // null keeps each ticket's own deadline
  countCancelled: boolean;
  effectiveOn?: string; // Only the deadline is scoped by opening date in Riyadh.
}

export interface Impact {
  onTime: number;
  eligible: number;
  affected: number; // Non-cancelled openings subject to the proposed deadline
  preserved: number; // Non-cancelled openings before its effective date
  rate: number | null;
  meetsTarget: boolean | null;
  minimumOnTime: number | null;
  minimumLimitMinutes: number | null;
  shortfall: number | null;
  changes: {
    ticket: Ticket;
    outcome: 'on_time' | 'late' | 'counted_cancelled';
    limitMinutes: number;
  }[];
  nearest: { ticket: Ticket; overrunMs: number; limitMinutes: number }[];
}

const maxLimitMinutes = 1440;

function inRange(value: unknown, max: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max;
}

export function validEffectiveOn(period: string, value: string) {
  return isCalendarDay(value) && value.slice(0, 7) === period;
}

export function isPolicy(input: unknown, period?: string): input is Policy {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const { targetPct, limitMinutes, countCancelled, effectiveOn } = input as Record<string, unknown>;
  return (
    inRange(targetPct, 100) &&
    (limitMinutes === null || inRange(limitMinutes, maxLimitMinutes)) &&
    typeof countCancelled === 'boolean' &&
    (effectiveOn === undefined ||
      (limitMinutes !== null &&
        period !== undefined &&
        typeof effectiveOn === 'string' &&
        validEffectiveOn(period, effectiveOn)))
  );
}

// Classify by the local calendar day. Flooring rather than rounding keeps the
// microsecond before midnight on the previous day, even for a pre-epoch ticket.
const riyadh = new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Riyadh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
function openingDay(micros: bigint) {
  const ms = Number(micros / 1000n) - (micros % 1000n < 0n ? 1 : 0);
  const { year, month, day } = Object.fromEntries(
    riyadh.formatToParts(ms).map(({ type, value }) => [type, value]),
  );
  return [year.padStart(4, '0'), month, day].join('-');
}

// To get k successes, one uniform deadline must cover the kth shortest
// non-cancelled duration. Counted cancellations can make k unreachable.
function uniformLimit(durationsMs: number[], k: number | null) {
  if (k === null || !durationsMs.length || k > durationsMs.length) return null;
  if (k <= 0) return 1;
  durationsMs.sort((a, b) => a - b);
  const minutes = Math.max(1, Math.ceil(durationsMs[k - 1] / 60_000));
  return minutes <= maxLimitMinutes ? minutes : null;
}

// Simulate a rule on one validated report. The original tickets stay unchanged.
export function evaluatePolicy(
  tickets: readonly Ticket[],
  policy: Policy,
  period?: string,
): Impact {
  if (!isPolicy(policy, period)) throw new RangeError('Invalid SLA policy');

  let onTime = 0;
  let eligible = 0;
  let preserved = 0;
  let fixedOnTime = 0;
  const durationsMs: number[] = [];
  const changes: Impact['changes'] = [];
  const late: Impact['nearest'] = [];

  for (const ticket of tickets) {
    const opened = instantMicros(ticket.openedAt);
    const closed = instantMicros(ticket.closedAt);
    if (
      opened === null ||
      closed === null ||
      closed < opened ||
      typeof ticket.cancelled !== 'boolean'
    ) {
      throw new RangeError('Invalid ticket duration or cancellation flag');
    }
    if (ticket.cancelled && !policy.countCancelled) continue;
    eligible += 1;
    const earlier = policy.effectiveOn !== undefined && openingDay(opened) < policy.effectiveOn;
    const limitMinutes = earlier
      ? ticket.limitMinutes
      : (policy.limitMinutes ?? ticket.limitMinutes);
    const timing = ticketTiming(opened, closed, limitMinutes, ticket.cancelled);
    if (!ticket.cancelled) {
      if (earlier) {
        preserved++;
        if (timing.outcome === 'on_time') fixedOnTime++;
      } else durationsMs.push(timing.elapsedMs);
    }
    const overrunMs = -timing.marginMs;
    const outcome = timing.outcome === 'cancelled' ? 'counted_cancelled' : timing.outcome;
    if (outcome === 'on_time') onTime += 1;
    if (outcome === 'late') late.push({ ticket, overrunMs, limitMinutes });
    if (outcome !== ticket.outcome) changes.push({ ticket, outcome, limitMinutes });
  }

  // Compare counts before rounding the percentage for display.
  const required = policy.targetPct * eligible;
  const minimumOnTime = eligible ? Math.ceil(required / 100) : null;
  const shortfall = minimumOnTime === null ? null : Math.max(0, minimumOnTime - onTime);
  late.sort((a, b) => {
    if (a.overrunMs !== b.overrunMs) return a.overrunMs - b.overrunMs;
    if (a.ticket.id === b.ticket.id) return 0;
    return a.ticket.id < b.ticket.id ? -1 : 1;
  });

  return {
    onTime,
    eligible,
    affected: policy.limitMinutes === null ? 0 : durationsMs.length,
    preserved,
    rate: eligible ? Math.round((1000 * onTime) / eligible) / 10 : null,
    meetsTarget: eligible ? 100 * onTime >= required : null,
    minimumOnTime,
    // A longer deadline cannot rescue a miss that predates the change.
    minimumLimitMinutes: uniformLimit(
      durationsMs,
      minimumOnTime === null ? null : minimumOnTime - fixedOnTime,
    ),
    shortfall,
    changes,
    nearest: late.slice(0, shortfall ?? 0),
  };
}
