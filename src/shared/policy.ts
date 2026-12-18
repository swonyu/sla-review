import { instantMicros, ticketTiming } from '../../scripts/audit.mjs';
import type { Ticket } from './contract.js';

export interface Policy {
  targetPct: number;
  limitMinutes: number | null; // null keeps each ticket's own deadline
  countCancelled: boolean;
}

export interface Impact {
  onTime: number;
  eligible: number;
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

function inRange(value: number, max: number) {
  return Number.isInteger(value) && value >= 1 && value <= max;
}

// To get k successes, one uniform deadline must cover the kth shortest
// non-cancelled duration. Counted cancellations can make k unreachable.
function uniformLimit(durationsMs: number[], k: number | null) {
  if (k === null || k > durationsMs.length) return null;
  durationsMs.sort((a, b) => a - b);
  const minutes = Math.max(1, Math.ceil(durationsMs[k - 1] / 60_000));
  return minutes <= maxLimitMinutes ? minutes : null;
}

// Simulate a rule on one validated report. The original tickets stay unchanged.
export function evaluatePolicy(tickets: readonly Ticket[], policy: Policy): Impact {
  if (
    !policy ||
    !inRange(policy.targetPct, 100) ||
    (policy.limitMinutes !== null && !inRange(policy.limitMinutes, maxLimitMinutes)) ||
    typeof policy.countCancelled !== 'boolean'
  ) {
    throw new RangeError('Invalid SLA policy');
  }

  let onTime = 0;
  let eligible = 0;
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
    const limitMinutes = policy.limitMinutes ?? ticket.limitMinutes;
    const timing = ticketTiming(opened, closed, limitMinutes, ticket.cancelled);
    if (!ticket.cancelled) durationsMs.push(timing.elapsedMs);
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
    rate: eligible ? Math.round((1000 * onTime) / eligible) / 10 : null,
    meetsTarget: eligible ? 100 * onTime >= required : null,
    minimumOnTime,
    minimumLimitMinutes: uniformLimit(durationsMs, minimumOnTime),
    shortfall,
    changes,
    nearest: late.slice(0, shortfall ?? 0),
  };
}
