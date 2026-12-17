// Always derive a static example from an isolated, empty in-memory instance.
// Never read a working database, environment database URL or developer notes.
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';
import { openDatabase, queries } from '../src/server/database';

const db = await openDatabase();
const sample = await db
  .transaction(async (tx) => {
    const sql = queries(tx);
    const reports = [];
    for (const { period } of await sql.periods()) {
      const report = await sql.report({ period });
      if (!report || report.reviews.length || report.summary.revision) {
        throw new Error('Expected clean sample data.');
      }
      reports.push(report);
    }
    return { reports, quarters: await sql.quarters() };
  })
  .finally(() => db.close());

await build({
  base: './',
  mode: 'demo',
  resolve: {
    alias: [{ find: /^\.\/api$/, replacement: resolve('src/demo/browser.ts') }],
  },
  define: {
    __SAMPLE_REPORTS__: JSON.stringify(sample.reports),
    __SAMPLE_QUARTERS__: JSON.stringify(sample.quarters),
  },
  build: { outDir: 'dist/demo' },
});
await writeFile('dist/demo/.nojekyll', '');
