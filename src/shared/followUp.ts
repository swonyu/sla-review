import type { FollowUp, Review, Submission } from './contract.js';

export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month];
}

export function isFollowUp(value: unknown): value is FollowUp {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  const { team, task, dueOn } = value as Record<string, unknown>;
  return (
    keys.length === 3 &&
    keys.every((key) => key === 'team' || key === 'task' || key === 'dueOn') &&
    (team === 'reporting' || team === 'operations' || team === 'quality') &&
    (task === 'exclusions' || task === 'deadlines' || task === 'timestamps') &&
    isCalendarDay(dueOn)
  );
}

// Call after validating the submission and checking its revision in the transaction.
export function resolveFollowUp(
  latest: Review | undefined,
  input: Submission,
): FollowUp | undefined | 'invalid' {
  const open = latest?.decision === 'flagged' ? latest.followUp : null;
  if (input.followUp === 'complete') return open ?? 'invalid';
  return input.followUp ?? (open ? 'invalid' : undefined);
}
