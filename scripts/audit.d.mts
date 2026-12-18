import type { Outcome, Summary, Ticket } from '../src/shared/contract.js';

export const MAX_BYTES: 1_000_000;
export type VerifiedSummary = Omit<Summary, 'revision'>;
export type EvidenceCode =
  | 'size'
  | 'json'
  | 'format'
  | 'rule'
  | 'period'
  | 'count'
  | 'ticket'
  | 'duplicate'
  | 'time'
  | 'limit'
  | 'outcome'
  | 'summary';

export class EvidenceError extends Error {
  readonly code: EvidenceCode;
  readonly ticketId?: string;
  readonly expectedOutcome?: Outcome;
  readonly reportedOutcome?: Outcome;
  constructor(code: EvidenceCode, ticketId?: string);
}

export function percent(n: number, d: number): number;
export function periodOf(ms: number): string;
export function instantMicros(value: unknown): bigint | null;
export function ticketTiming(
  openedUs: bigint,
  closedUs: bigint,
  limitMinutes: number,
  cancelled: boolean,
): { elapsedMs: number; marginMs: number; outcome: Outcome };
export function verify(value: unknown): VerifiedSummary;
export function verifyBytes(bytes: Uint8Array): VerifiedSummary;
type SourceTicket = Pick<Ticket, 'id' | 'openedAt' | 'closedAt' | 'limitMinutes' | 'cancelled'>;
export function readSource(bytes: Uint8Array): {
  summary: VerifiedSummary;
  tickets: SourceTicket[];
};
export function readEvidence(bytes: Uint8Array): {
  summary: VerifiedSummary;
  tickets: (SourceTicket & { outcome: Outcome })[];
};
export function hasUnambiguousFields(text: string, records: readonly object[]): boolean;
export function isExactRate(onTime: number, total: number, percent: number): boolean;
export function describeRate(
  result: Pick<
    VerifiedSummary,
    'onTime' | 'eligible' | 'adjustedPct' | 'targetPct' | 'meetsTarget'
  >,
): string;
