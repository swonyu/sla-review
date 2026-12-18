import { expect, test } from '@playwright/test';
import { eachBuild } from './builds.js';
import type { Report } from '../../src/shared/contract.js';

eachBuild((mode, base) => {
  if (mode !== 'client') return;
  test('a 320px ticket panel shows the full elapsed time and limit in both languages', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    let id = '';
    await page.route(base() + '/graphql', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      const report: Report = json.data.report;
      const ticket = report.tickets.find((row) => row.outcome === 'late')!;
      id = ticket.id;
      ticket.openedAt = new Date(Date.parse(ticket.closedAt) - 3600001)
        .toISOString()
        .replace('.999Z', '.999999Z');
      ticket.elapsedMinutes = 60 + 1 / 60_000_000;
      await route.fulfill({ response, json });
    });
    await page.goto(base());
    await page.locator('[data-ticket]').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const ar of [false, true]) {
      if (ar) await page.locator('#language').click();
      await page.locator('[data-ticket="' + id + '"]').click();
      const details = page.locator('dialog .duration');
      await expect(details.locator('strong')).toHaveText([
        '01:00:00.000001',
        ar ? '60 د' : '60 min',
      ]);
      await page.evaluate(() => document.fonts.ready);
      expect(await details.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog')).toHaveCount(0);
    }
  });
});
