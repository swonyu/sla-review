import { Interrupted } from '../../../scripts/interrupt.js';
import { createHash } from 'node:crypto';
import { describeRate } from '../../../scripts/audit.mjs';
import { replayJuly } from './july.js';
import { withTemporaryServer } from './temporary.js';

if (process.argv.length !== 2) {
  console.error('Use npm run replay without arguments. Only the bundled example is supported.');
  process.exitCode = 2;
} else {
  try {
    const { before, after, bytes, summary } = await withTemporaryServer(replayJuly);
    console.log('July 2026 in Asia/Riyadh. Temporary MongoDB collection.');
    console.table({ original: before, indexed: after });
    console.log('PostgreSQL', describeRate(summary));
    console.log(
      'Every source ticket matches. The export matches the reference file byte for byte.',
    );
    console.log('July evidence SHA-256', createHash('sha256').update(bytes).digest('hex'));
  } catch (error) {
    if (error instanceof Interrupted) {
      console.error(error.message);
      process.exitCode = error.exitCode;
    } else {
      console.error(
        'Replay failed. Check that mongod is on PATH and run npm run test:live for details.',
      );
      process.exitCode = 1;
    }
  }
}
