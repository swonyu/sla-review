import type { Submission } from '../shared/contract.js';
import { isFollowUp } from '../shared/followUp.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPeriod(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function parseSubmission(value: unknown): Submission | null {
  if (!isRecord(value)) return null;
  const { period, expectedRevision, decision, note, followUp } = value;
  const hasFollowUp = Object.hasOwn(value, 'followUp');
  if (
    Object.keys(value).length !== (hasFollowUp ? 5 : 4) ||
    !isPeriod(period) ||
    typeof expectedRevision !== 'number' ||
    !Number.isInteger(expectedRevision) ||
    expectedRevision < 0 ||
    expectedRevision > 2_147_483_647 ||
    (decision !== 'acknowledged' && decision !== 'flagged') ||
    typeof note !== 'string' ||
    /(?![\t\n\r])\p{Cc}|\p{Cs}/u.test(note)
  ) {
    return null;
  }
  const trimmed = note.trim();
  const length = [...trimmed].length;
  if (length < 3 || length > 500) return null;
  const input: Submission = { period, expectedRevision, decision, note: trimmed };
  if (hasFollowUp) {
    if (decision === 'flagged' && isFollowUp(followUp)) input.followUp = followUp;
    else if (decision === 'acknowledged' && followUp === 'complete') input.followUp = followUp;
    else return null;
  }
  return input;
}
