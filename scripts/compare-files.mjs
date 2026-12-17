// Run with Node alone. Exit 0 for a match, 1 for a difference and 2 for invalid input.
import { describeRate, explain, readFileBytes } from './verify.mjs';
import { compareBytes, ComparisonError } from './compare.mjs';

function counts(name, summary) {
  console.log(
    `${name} ${summary.period} · ${summary.total} total · ${summary.cancelled} cancelled · ${describeRate(summary)}`,
  );
}

if (process.argv.length !== 4) {
  console.error('Usage: node scripts/compare-files.mjs <source.json> <export.json>');
  process.exitCode = 2;
} else {
  let side = 'source';
  try {
    const source = readFileBytes(process.argv[2]);
    side = 'evidence';
    const evidence = readFileBytes(process.argv[3]);
    const result = compareBytes(source, evidence);
    counts('Source', result.source);
    counts('Export', result.evidence);
    console.log(
      `${result.status === 'match' ? 'Match' : 'Mismatch'} · ${result.unchanged} unchanged`,
    );
    for (const id of result.missing) console.log('Missing from export', id);
    for (const id of result.extra) console.log('Extra in export', id);
    for (const row of result.changed) console.log('Changed', row.id, row.fields.join(', '));
    if (result.status === 'mismatch') process.exitCode = 1;
  } catch (error) {
    if (error instanceof ComparisonError) side = error.side;
    console.error(side === 'source' ? 'Invalid source:' : 'Invalid export:', explain(error));
    process.exitCode = 2;
  }
}
