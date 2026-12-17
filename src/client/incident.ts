import raw from '../../examples/july.json';
import shorter from '../../examples/july-missing-midnight.json';
import complete from '../../examples/july-report.json';
import { readSource } from '../../scripts/audit.mjs';
import { compareBytes, ComparisonError, inspectBytes } from '../../scripts/compare.mjs';
import { augustStart, julyControls, julyStart } from '../../scripts/july-fixture.js';

const ranges = {
  after: { from: julyStart, until: augustStart, includeStart: false },
  utc: { from: Date.UTC(2026, 6, 1), until: Date.UTC(2026, 7, 1), includeStart: true },
  riyadh: { from: julyStart, until: augustStart, includeStart: true },
};

export type Cutoff = keyof typeof ranges;
export type Incident = ReturnType<typeof julyIncident>;
export type CutoffResult = ReturnType<typeof checkCutoff>;

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const ids = (rows: { id: string }[]): readonly string[] => rows.map((row) => row.id);
const source = encode(raw);
const originalExport = encode(shorter);
const replacementExport = encode(complete);

// Only freeze the checker's fresh results, never the shared fixture imports.
function immutable<const T extends object>(result: T): Readonly<T> {
  for (const value of Object.values(result)) {
    if (value && typeof value === 'object') immutable(value);
  }
  return Object.freeze(result);
}

export function julyIncident() {
  const { comparison: original, detail } = inspectBytes(source, originalExport);
  const ticket = detail(original.missing[0]);
  if (original.missing.length !== 1 || !ticket?.source || ticket.evidence !== null) {
    throw new Error('Expected a missing ticket in the July example.');
  }
  return immutable({ original, ticket: { id: ticket.id, source: ticket.source, evidence: null } });
}

export function checkCutoff(cutoff: Cutoff) {
  const { from, until, includeStart } = ranges[cutoff];
  const { tickets } = readSource(source);
  const controls = julyControls();
  const selected = [...tickets, ...controls].filter(({ closedAt }) => {
    const time = Date.parse(closedAt);
    return (includeStart ? time >= from : time > from) && time < until;
  });
  // Membership is observable even when the selection spans two Riyadh months.
  const result = {
    cutoff,
    from: new Date(from).toISOString(),
    until: new Date(until).toISOString(),
    includeStart,
    total: selected.length,
    missing: ids(tickets.filter((row) => !selected.includes(row))),
    extra: ids(controls.filter((row) => selected.includes(row))),
  };

  try {
    const trial = compareBytes(encode(selected), replacementExport);
    const summary = trial.source;
    if (trial.status === 'match') {
      // A replacement must also agree with the untouched source, not just the selection.
      const replacement = compareBytes(source, replacementExport);
      if (replacement.status === 'match') {
        return immutable({ ...result, status: 'verified', summary, replacement });
      }
    }
    return immutable({ ...result, status: 'held', summary, replacement: null });
  } catch (error) {
    if (error instanceof ComparisonError && error.side === 'source' && error.code === 'period') {
      return immutable({ ...result, status: 'mixed', summary: null, replacement: null });
    }
    throw error;
  }
}
