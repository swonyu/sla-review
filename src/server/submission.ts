import type { Submission } from '../shared/contract.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isPeriod(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function parseSubmission(value: unknown): Submission | null {
  if (!isRecord(value) || Object.keys(value).length !== 4) return null;
  const { period, expectedRevision, decision, note } = value;
  if (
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
  return { period, expectedRevision, decision, note: trimmed };
}
