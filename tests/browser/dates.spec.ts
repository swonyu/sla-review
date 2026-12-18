import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { accessible, eachBuild } from './builds.js';

const juneRule = '/#policy/2026-06/90/55/exclude/2026-06-16';

async function downloadBrief(page: Page, period = '2026-06') {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#policy-brief').click(),
  ]);
  expect(file.suggestedFilename()).toBe(`sla-policy-${period}.txt`);
  return readFile(await file.path(), 'utf8');
}

eachBuild((mode, base) => {
  test('dated rule link compares the June proposal and downloads both languages', async ({
    page,
  }) => {
    await page.goto(base() + juneRule);
    const score = page.locator('.rule-score');
    const date = page.locator('#policy-date');
    await expect(date).toHaveValue('2026-06-16');
    await expect(score).toContainText('83 / 92');
    await expect(score).toContainText('Met the target of 90%');
    await expect(page.locator('#policy-scope')).toContainText(
      '45 under the proposed limit · 47 under earlier limits',
    );
    await expect(page.locator('#policy-changes summary bdi')).toHaveText([
      'T-2606-092',
      'T-2606-098',
    ]);
    const brief = await downloadBrief(page);
    for (const line of [
      '85/92 (92.4%) on time · target 90% · target met',
      '83/92 (90.2%) on time · target 90% · target met',
      '45 non-cancelled tickets opened at or after 00:00 Riyadh time on 2026-06-16',
      'Each earlier ticket keeps its recorded deadline',
      'Earlier non-cancelled openings · 47',
      'Cancelled tickets · 8',
      'المهلة',
      '83/92 (90.2%) ضمن المهلة',
      'بتوقيت الرياض',
      mode === 'demo' ? 'Calculated in the browser' : 'local SQL check matched',
    ])
      expect(brief).toContain(line);
    expect(brief).not.toMatch(/T-2606|reviewer|revision/i);
    if (mode === 'demo') {
      expect(brief).not.toContain('SQL');
      expect(brief).toContain('synthetic');
    } else expect(brief).not.toContain('synthetic');
    await page.locator('#policy-limit').fill('54');
    await expect(score).toContainText('82 / 92');
    await page.getByRole('button', { name: 'Try 55 min' }).press('Enter');
    await expect(score).toBeFocused();
    await expect(date).toHaveValue('2026-06-16');
    await date.selectOption('');
    await expect(score).toContainText('80 / 92');
    await expect(score).toContainText('Below the target');
    await page.locator('#policy-reset').click();
    await expect(date).toHaveValue('');
    await expect(score).toContainText('85 / 92');
  });

  test('Arabic on a narrow screen keeps the date and an explicit original-sized limit', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript(() => {
      localStorage.setItem('sla-language', 'ar');
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (url: string) => {
            document.body.dataset.copied = url;
          },
        },
      });
    });
    await page.goto(base() + juneRule);
    const date = page.locator('#policy-date');
    await expect(date).toHaveAccessibleName('بداية تطبيق المهلة');
    await expect(date.locator('option')).toHaveCount(31);
    await page.locator('#policy-limit').focus();
    await page.keyboard.press('Tab');
    await expect(date).toBeFocused();
    await date.selectOption('2026-06-30');
    await expect(date).toHaveValue('2026-06-30');
    await page.locator('#policy-limit').fill('٦٠');
    await page.locator('#policy-link').click();
    await expect(page.locator('body')).toHaveAttribute(
      'data-copied',
      base() + '/#policy/2026-06/90/60/exclude/2026-06-30',
    );
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    expect(await page.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await accessible(page);
    await page.locator('#policy-limit').fill('0');
    await expect(page.locator('#policy-brief')).toHaveCount(0);
    await page.locator('#policy-reset').click();
    await expect(date).toHaveValue('');
  });

  test('rejects a date outside the month and handles zero eligible tickets', async ({ page }) => {
    await page.goto(base() + '/#policy/2026-06/90/55/exclude/2026-06-31');
    await expect(page.locator('#test-policy')).toBeEnabled();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goto(base() + '/#policy/2026-04/90/55/exclude/2026-04-01');
    await expect(page.locator('.rule-score')).toContainText('No eligible tickets');
    const empty = await downloadBrief(page, '2026-04');
    expect(empty).toContain('0 eligible tickets');
    expect(empty).toContain('Confirm the cancellation rule');
    expect(empty).not.toContain('0/0');
    await expect(page.locator('#policy-try')).toHaveCount(0);
    await expect(page.locator('#policy-scope')).toContainText(
      '0 under the proposed limit · 0 under earlier limits',
    );
    await page.locator('#policy-cancelled').check();
    await expect(page.locator('.rule-score')).toContainText('0 / 8');
    await expect(page.locator('#policy-try')).toHaveCount(0);
  });

  test('keeps earlier misses when no new deadline can reach the target', async ({ page }) => {
    await page.goto(base() + '/#policy/2026-05/90/71/exclude/2026-05-31');
    await expect(page.locator('.rule-score')).toContainText('30 / 36');
    await expect(page.locator('#policy-scope')).toContainText(
      '0 under the proposed limit · 36 under earlier limits',
    );
    await expect(page.locator('.rule-bound')).toContainText(
      'No limit from 1 to 1440 minutes can meet this target',
    );
    await expect(page.locator('#policy-try')).toHaveCount(0);
  });

  test('download describes one affected ticket or one preserved deadline in both languages', async ({
    page,
  }) => {
    await page.goto(base() + '/#policy/2026-05/90/55/exclude/2026-05-30');
    const affected = await downloadBrief(page, '2026-05');
    expect(affected).toContain('1 non-cancelled ticket opened at or after');
    expect(affected).toContain('Earlier non-cancelled openings · 35');
    expect(affected).toContain('عدد التذاكر غير الملغاة بالمهلة المقترحة 1 وبالمهل السابقة 35');
    await page.locator('#policy-date').selectOption('2026-05-01');
    const preserved = await downloadBrief(page, '2026-05');
    expect(preserved).toContain('35 non-cancelled tickets opened at or after');
    expect(preserved).toContain(
      'Each earlier ticket keeps its recorded deadline, even if it closed after the change. Earlier non-cancelled openings · 1.',
    );
    expect(preserved).toContain('عدد التذاكر غير الملغاة بالمهلة المقترحة 35 وبالمهل السابقة 1');
  });

  if (mode === 'client') {
    test('withholds a mismatched brief and retries the same settings', async ({ page }) => {
      await page.goto(base() + juneRule);
      const downloads: string[] = [];
      page.on('download', (file) => downloads.push(file.suggestedFilename()));
      for (const mismatch of ['count', 'ticket ID']) {
        await page.route(
          '**/api/policy-check',
          async (route) => {
            const original = await route.fetch();
            const body = await original.json();
            expect(body.changedIds).toEqual(['T-2606-092', 'T-2606-098']);
            const changed =
              mismatch === 'count' ? { onTime: 0 } : { changedIds: ['T-2606-092', 'T-2606-099'] };
            await route.fulfill({ json: { ...body, ...changed } });
          },
          { times: 1 },
        );
        const response = page.waitForResponse('**/api/policy-check');
        await page.locator('#policy-brief').click();
        await (await response).finished();
        await expect(page.locator('#policy-brief-status')).toContainText('Could not confirm');
        expect(downloads).toHaveLength(0);
      }
      expect(await downloadBrief(page)).toContain('83/92');
      expect(downloads).toHaveLength(1);
    });

    test('changing settings while SQL checks an older proposal discards that download', async ({
      page,
    }) => {
      await page.goto(base() + juneRule);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/api/policy-check',
        async (route) => {
          const response = await route.fetch();
          await gate;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      const downloads: string[] = [];
      page.on('download', (file) => downloads.push(file.suggestedFilename()));
      const oldResponse = page.waitForResponse('**/api/policy-check');
      try {
        await page.locator('#policy-brief').click();
        await expect(page.locator('#policy-brief')).toBeDisabled();
        await page.locator('#policy-limit').fill('54');
        await expect(page.locator('#policy-brief')).toBeEnabled();
      } finally {
        release();
      }
      await (await oldResponse).finished();
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      expect(downloads).toHaveLength(0);
      const latest = await downloadBrief(page);
      expect(latest).toContain('82/92');
      expect(downloads).toHaveLength(1);
    });
  }
});
