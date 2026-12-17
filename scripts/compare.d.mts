import { EvidenceError, type VerifiedSummary } from './audit.mjs';

export type SourceField = 'openedAt' | 'closedAt' | 'limitMinutes' | 'cancelled';
export interface Comparison {
  /** A mismatch means both files passed validation but their raw rows differ. */
  status: 'match' | 'mismatch';
  source: VerifiedSummary;
  evidence: VerifiedSummary;
  /** IDs present only in the supplied source. */
  missing: string[];
  /** IDs present only in the verified export. */
  extra: string[];
  /** One entry per shared ID with different raw fields, even if its outcome stayed the same. */
  changed: { id: string; fields: SourceField[] }[];
  /** Shared IDs with all four raw fields identical. */
  unchanged: number;
}

export class ComparisonError extends EvidenceError {
  readonly side: 'source' | 'evidence';
  constructor(side: 'source' | 'evidence', error: EvidenceError);
}

/** Throws ComparisonError for an invalid input. All ID lists are sorted. */
export function compareBytes(sourceBytes: Uint8Array, evidenceBytes: Uint8Array): Comparison;
