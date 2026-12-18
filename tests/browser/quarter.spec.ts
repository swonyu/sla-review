import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { loadReport } from '../../src/client/api.js';
import { accessible, eachBuild } from './builds.js';

const quarterLink = '/#quarter/2026-Q2';

async function juneExport(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#export').click(),
  ]);
  expect(file.suggestedFilename()).toBe('sla-review-2026-06.json');
  return readFile(await file.path());
}

async function inspectQuarter(page: Page, language: 'en' | 'ar') {
  const [title, met, missed] =
    language === 'en' ? ['Q2 2026', 'Met', 'Missed'] : ['الربع الثاني 2026', 'تحقّق', 'لم يتحقّق'];
  const quarter = page.getByRole('dialog').locator('section#quarter');
  await expect(quarter).toHaveAttribute('data-quarter', '2026-Q2');
  await expect(quarter.getByRole('heading', { name: title })).toBeVisible();
  await expect(quarter.locator('#quarter-rate')).toHaveText('89.8%');
  await expect(quarter.locator('#quarter-base')).toContainText('115 / 128');

  const gap = quarter.locator('details#quarter-gap');
  await expect(gap).toHaveJSProperty('open', false);
  await page.locator('.monthly').press('Tab');
  await expect(gap.locator('summary')).toBeFocused();
  await page.keyboard.press('Enter');
  for (const [scenario, tickets, rate, verdict] of [
    ['recovered', '116 / 128', '90.6%', met],
    ['one', '116 / 129', '89.9%', missed],
    ['additional', '117 / 130', '90.0%', met],
  ]) {
    const row = gap.locator(`[data-case="${scenario}"]`);
    await expect(row).toBeVisible();
    await expect(row).toContainText(tickets);
    await expect(row).toContainText(`${rate} ${verdict}`);
  }
}

eachBuild((mode, base) => {
  test('quarter scenarios leave the June export unchanged', async ({ page }) => {
    await page.goto(base());
    const before = await juneExport(page);
    const compare = page.locator('#compare');
    await compare.press('Enter');
    await inspectQuarter(page, 'en');
    await page.keyboard.press('Escape');
    await expect(compare).toBeFocused();
    expect(await juneExport(page)).toEqual(before);
  });

  test('Back returns from a policy link to the quarter and May opens its actual report', async ({
    page,
  }) => {
    await page.goto(base() + quarterLink);
    await expect(page.locator('#quarter-rate')).toHaveText('89.8%');
    await page.goto(base() + '/#policy/2026-05/90/71/exclude');
    await expect(page.locator('.rule-score')).toContainText('33 / 36');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await page.goBack();
    await expect(page.locator('#quarter-rate')).toHaveText('89.8%');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.locator('#period')).toHaveValue('2026-06');
    await page.locator('[data-period="2026-05"]').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('#period')).toHaveValue('2026-05');
    await expect(page.locator('.comparison')).toContainText('83.3%');
    await expect(page).toHaveURL(base() + '/');
  });

  test('Arabic quarter details fit a phone and lead to April with no eligible tickets', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base());
    await page.locator('#language').click();
    await page.locator('#compare').click();
    await inspectQuarter(page, 'ar');
    expect(await page.locator('.monthly').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await accessible(page);
    // Selecting April overrides a quarter link queued behind this comparison.
    await page.goto(base() + quarterLink);
    await page.locator('[data-period="2026-04"]').click();
    await expect(page).toHaveURL(base() + '/');
    await expect(page.locator('#period')).toHaveValue('2026-04');
    await expect(page.locator('[data-ticket]')).toHaveCount(8);
    await expect(page.locator('.comparison')).not.toContainText('%');
  });

  test('a quarter link waits for the May review and preserves its draft', async ({ page }) => {
    await page.goto(base());
    const period = page.locator('#period');
    await period.selectOption('2026-05');
    await page.locator('#review').click();
    const note = page.locator('#note');
    await page.locator('[value="flagged"]').check();
    await note.fill('Check the May closures');
    await page.goto(base() + quarterLink);
    await expect(period).toHaveValue('2026-05');
    await note.press('Escape');
    await expect(page.locator('#quarter-rate')).toHaveText('89.8%');
    await expect(period).toHaveValue('2026-06');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(base() + '/');
    await period.selectOption('2026-05');
    await page.locator('#review').click();
    await expect(note).toHaveValue('Check the May closures');
    await expect(page.locator('[value="flagged"]')).toBeChecked();
  });

  if (mode === 'client') {
    test('a malformed response keeps the quarter link available for retry', async ({ page }) => {
      type Data = Awaited<ReturnType<typeof loadReport>>;
      const cases: [string, (data: Data) => void][] = [
        [
          'closing before opening',
          ({ report }) => {
            report.tickets[0].openedAt = '2026-06-01T00:00:00.000Z';
          },
        ],
        [
          'duplicate replaces a ticket',
          ({ report }) => {
            report.tickets[0] = report.tickets[1];
          },
        ],
        [
          'missing eligible verdict',
          ({ report }) => {
            report.summary.meetsTarget = null;
          },
        ],
        ['missing April from the quarter', ({ quarters }) => quarters[0].periods.shift()],
        ['missing April from the menu', ({ periods }) => periods.pop()],
        [
          'invalid target',
          ({ report }) => {
            report.summary.targetPct = -3;
          },
        ],
        [
          'wrong scenario rate',
          ({ quarters }) => {
            quarters[0].oneAddedPct = 90;
          },
        ],
        ['null quarter', (data) => Object.assign(data, { quarters: [null] })],
        ['missing months', ({ quarters }) => Object.assign(quarters[0], { periods: undefined })],
        ['wrong quarter', ({ quarters }) => Object.assign(quarters[0], { quarter: '2026-Q1' })],
        ['missing June', ({ quarters }) => quarters[0].periods.pop()],
        ['invalid month', ({ periods }) => Object.assign(periods[2], { period: '2026-13' })],
        ['text rate', ({ quarters }) => Object.assign(quarters[0], { adjustedPct: '89.8' })],
        ['text scenario', ({ quarters }) => Object.assign(quarters[0], { recoveredPct: '90.6' })],
        [
          'invalid timestamp',
          ({ report }) => Object.assign(report.tickets[0], { closedAt: 'unknown' }),
        ],
        [
          'impossible day',
          ({ report }) =>
            Object.assign(report.tickets[0], { openedAt: '2026-02-29T12:00:00.000Z' }),
        ],
      ];
      const errors: Error[] = [];
      page.on('pageerror', (error) => errors.push(error));
      for (const [reason, change] of cases) {
        await test.step(reason, async () => {
          await page.route(
            base() + '/graphql',
            async (route) => {
              const response = await route.fetch();
              const json = await response.json();
              change(json.data);
              await route.fulfill({ response, json });
            },
            { times: 1 },
          );
          if (page.url() === 'about:blank') await page.goto(base() + quarterLink);
          else await page.reload();
          const alert = page.getByRole('alert');
          await expect(alert).toContainText('June 2026');
          await expect(page.getByRole('dialog')).toHaveCount(0);
          await alert.getByRole('button', { name: 'Try again' }).click();
          await expect(page.locator('#quarter-rate')).toHaveText('89.8%');
          await expect(page).toHaveURL(base() + quarterLink);
          expect(errors).toEqual([]);
        });
      }
    });

    test('a failed quarter link opens only after a successful retry', async ({ page }) => {
      await page.route('**/graphql', (route) => route.abort(), { times: 1 });
      await page.goto(base() + quarterLink);
      const alert = page.getByRole('alert');
      await expect(alert).toContainText('June 2026');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator('#export')).toHaveCount(0);
      await alert.getByRole('button', { name: 'Try again' }).press('Enter');
      await expect(page.locator('#quarter-rate')).toHaveText('89.8%');
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(alert).toHaveCount(0);
    });
  }
});
