// Inspect the recorded samples without installing the application or starting a database.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const input = new URL('../docs/report-samples.jsonl', import.meta.url);
const runs = readFileSync(input, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));

function describe(samples) {
  assert.equal(samples.length, 52);
  assert(samples.every((ms) => Number.isFinite(ms) && ms > 0));
  const sorted = samples.sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const median = (sorted[middle - 1] + sorted[middle]) / 2;
  const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
  return [median, p95].map((ms) => ms.toFixed(3)).join(' / ');
}

const results = [];
assert.equal(runs.length, 24);
for (const tickets of [148, 60148, 120148]) {
  const group = runs.filter((row) => row.tickets === tickets);
  for (const field of ['fingerprint', 'graphQLFingerprint']) {
    assert.match(group[0][field], /^[0-9a-f]{64}$/);
    assert(
      group.every((row) => row[field] === group[0][field]),
      `${field} changed at ${tickets}`,
    );
  }
  for (const build of ['baseline', 'app']) {
    const subset = group.filter((row) => row.build === build);
    assert.equal(subset.length, 4);
    const indexBytes = subset[0].indexBytes;
    assert(subset.every((row) => row.indexBytes === indexBytes));
    assert(subset.every((row) => row.times.length === 13 && row.graphTimes.length === 13));
    results.push({
      tickets,
      build,
      'SQL median / p95': describe(subset.flatMap((row) => row.times)),
      'GraphQL median / p95': describe(subset.flatMap((row) => row.graphTimes)),
      indexBytes,
    });
  }
}
console.log('Recorded results match across builds. Times in milliseconds.');
console.table(results);
