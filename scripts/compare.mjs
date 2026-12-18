// Pure, local comparison. Each file has to pass its own checks before we join by ID.
import { EvidenceError, readEvidence, readSource, instantMicros, ticketTiming } from './audit.mjs';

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
function compare(sourceBytes, evidenceBytes, pairs) {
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
      pairs?.set(row.id, { source: row, evidence: null });
      continue;
    }
    reported.delete(row.id);
    const differences = fields.filter((field) => row[field] !== item[field]);
    if (differences.length) {
      changed.push({ id: row.id, fields: differences });
      pairs?.set(row.id, { source: row, evidence: item });
    } else unchanged += 1;
  }
  const extra = [...reported.keys()].sort();
  if (pairs) {
    for (const [id, item] of reported) pairs.set(id, { source: null, evidence: item });
  }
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

export function compareBytes(sourceBytes, evidenceBytes) {
  return compare(sourceBytes, evidenceBytes);
}

function detailRow(row) {
  if (!row) return null;
  const { openedAt, closedAt, limitMinutes, cancelled } = row;
  return {
    openedAt,
    closedAt,
    limitMinutes,
    cancelled,
    ...ticketTiming(instantMicros(openedAt), instantMicros(closedAt), limitMinutes, cancelled),
  };
}

// Only an explicit inspection keeps rows for later lookup. Return fresh values
// so a caller editing a detail cannot change the next lookup.
export function inspectBytes(sourceBytes, evidenceBytes) {
  const pairs = new Map();
  const comparison = compare(sourceBytes, evidenceBytes, pairs);
  function detail(id) {
    const pair = pairs.get(id);
    if (!pair) return null;
    return { id, source: detailRow(pair.source), evidence: detailRow(pair.evidence) };
  }
  return { comparison, detail };
}
