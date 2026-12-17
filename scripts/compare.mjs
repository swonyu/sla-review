// Pure, local comparison. Each file has to pass its own checks before we join by ID.
import { EvidenceError, readEvidence, readSource } from './audit.mjs';

const fields = ['openedAt', 'closedAt', 'limitMinutes', 'cancelled'];

export class ComparisonError extends EvidenceError {
  constructor(side, error) {
    super(error.code, error.ticketId);
    this.name = 'ComparisonError';
    this.side = side;
    if (error.expectedOutcome) {
      this.expectedOutcome = error.expectedOutcome;
      this.reportedOutcome = error.reportedOutcome;
    }
  }
}

function read(side, bytes) {
  try {
    return side === 'source' ? readSource(bytes) : readEvidence(bytes);
  } catch (error) {
    if (error instanceof EvidenceError) throw new ComparisonError(side, error);
    throw error;
  }
}

/**
 * Returns a mismatch only for two valid files. Each ID belongs to exactly one
 * group. Missing and extra are relative to the source. A match says nothing
 * about the origin or completeness of the source itself.
 */
export function compareBytes(sourceBytes, evidenceBytes) {
  const source = read('source', sourceBytes);
  const evidence = read('evidence', evidenceBytes);
  const reported = new Map(evidence.tickets.map((ticket) => [ticket.id, ticket]));
  const missing = [];
  const changed = [];
  let unchanged = 0;
  for (const row of source.tickets) {
    const item = reported.get(row.id);
    if (!item) {
      missing.push(row.id);
      continue;
    }
    reported.delete(row.id);
    const differences = fields.filter((field) => row[field] !== item[field]);
    if (differences.length) changed.push({ id: row.id, fields: differences });
    else unchanged += 1;
  }
  const extra = [...reported.keys()].sort();
  missing.sort();
  changed.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    status: missing.length || extra.length || changed.length ? 'mismatch' : 'match',
    source: source.summary,
    evidence: evidence.summary,
    missing,
    extra,
    changed,
    unchanged,
  };
}
