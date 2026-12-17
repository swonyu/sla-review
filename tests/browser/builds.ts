import { once } from 'node:events';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createApp } from '../../src/server/app.js';

export async function accessible(page: Page) {
  const scan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    scan.violations.map(({ id, nodes }) => [id, nodes.slice(0, 2).map((n) => n.target)]),
  ).toEqual([]);
}

// Register the same journeys against the Node service and the static build.
// Each suite gets its own server, database and loopback-only browser requests.
export function eachBuild(run: (mode: 'client' | 'demo', url: () => string) => void) {
  for (const mode of ['client', 'demo'] as const) {
    test.describe(mode === 'client' ? 'Node API' : 'Static example', () => {
      let app: Awaited<ReturnType<typeof createApp>>;
      let base: string;
      test.beforeAll(async () => {
        app = await createApp({ staticDir: resolve('dist', mode) });
        app.server.listen(0, '127.0.0.1');
        await once(app.server, 'listening');
        const address = app.server.address();
        if (!address || typeof address === 'string') throw new Error('Expected loopback server');
        base = `http://127.0.0.1:${address.port}`;
      });
      test.afterAll(async () => {
        await app?.close();
      });

      test.beforeEach(async ({ context }) => {
        await context.route('**/*', async (route) => {
          const req = route.request();
          const local = req.url().startsWith(base + '/');
          if (!local || (mode === 'demo' && req.method() !== 'GET')) {
            await route.abort();
            throw new Error('Unexpected network request: ' + new URL(req.url()).pathname);
          }
          await route.continue();
        });
      });

      run(mode, () => base);
    });
  }
}
