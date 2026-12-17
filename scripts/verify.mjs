// Run with Node alone. The browser and CLI use the same independent verifier.
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { describeRate, EvidenceError, MAX_BYTES, verifyBytes } from './audit.mjs';

export { describeRate, verify } from './audit.mjs';

export function readFileBytes(path) {
  const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = fstatSync(file);
    if (!info.isFile()) throw new Error();
    if (info.size > MAX_BYTES) throw new EvidenceError('size');
    // One extra byte detects growth without ever switching to an unbounded read.
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const read = readSync(file, bytes, length, bytes.length - length);
      if (!read) break;
      length += read;
    }
    if (length !== info.size) throw new Error();
    return bytes.subarray(0, length);
  } finally {
    closeSync(file);
  }
}

export function explain(error) {
  if (!(error instanceof EvidenceError)) return 'Could not read a regular JSON file';
  if (error.expectedOutcome) {
    return `${error.ticketId} reports ${error.reportedOutcome}, expected ${error.expectedOutcome}`;
  }
  return error.ticketId ? `${error.ticketId} · ${error.message}` : error.message;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) {
    console.error('Usage: node scripts/verify.mjs <export.json>');
    process.exitCode = 1;
  } else {
    try {
      const result = verifyBytes(readFileBytes(process.argv[2]));
      const outcome = describeRate(result);
      console.log(`Verified ${result.period} · ${outcome} · ${result.cancelled} cancelled`);
    } catch (error) {
      console.error('Verification failed:', explain(error));
      process.exitCode = 1;
    }
  }
}
