import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { accessible, eachBuild } from './builds.js';

async function exportMay(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#export').click(),
  ]);
  expect(file.suggestedFilename()).toBe('sla-review-2026-05.json');
  return readFile(await file.path(), 'utf8');
}

async function stubClipboard(page: Page, permission: 'allow' | 'deny') {
  await page.addInitScript((permission) => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(text: string) {
          if (permission === 'deny') throw new DOMException('Denied', 'NotAllowedError');
          document.body.dataset.copied = text;
        },
      },
    });
  }, permission);
}

async function followLink(page: Page, hash: string) {
  await page.evaluate(
    (hash) =>
      new Promise<void>((resolve) => {
        window.addEventListener('hashchange', () => resolve(), { once: true });
        location.hash = hash;
      }),
    hash,
  );
}

eachBuild((mode, base) => {
  test('closing the policy panel keeps one working ticket log and its filters', async ({
    page,
  }) => {
    await page.goto(base());
    const late = page.locator('[data-filter=late]');
    const search = page.locator('#search');
    const tickets = page.locator('[data-ticket]');
    const log = page.locator('#ticket-log');
    await late.click();
    await search.fill('006');
    await page.locator('#test-policy').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(tickets).toHaveCount(100);
    await expect(log).toBeVisible();
    await expect(late).toHaveAttribute('aria-pressed', 'true');
    await expect(search).toHaveValue('006');
    const ticket = log.locator('.ticket-link');
    await expect(ticket).toHaveText('T-2606-006');
    await ticket.click();
    await expect(page.getByRole('dialog')).toHaveAccessibleName('T-2606-006');
    await page.keyboard.press('Escape');

    for (const [period, count] of [
      ['2026-05', 40],
      ['2026-06', 100],
    ] as const) {
      await page.locator('#period').selectOption(period);
      await expect(tickets).toHaveCount(count);
      await expect(log).toBeVisible();
      expect(
        await tickets.evaluateAll(
          (items) => new Set(items.map((el) => el.getAttribute('data-ticket'))).size,
        ),
      ).toBe(count);
    }
  });

  test('trying the 71-minute limit changes three May outcomes and preserves the export', async ({
    page,
  }) => {
    await page.goto(base());
    await page.locator('#period').selectOption('2026-05');
    await expect(page.locator('.comparison')).toContainText('83.3%');
    const before = await exportMay(page);
    expect(JSON.parse(before).summary).toMatchObject({
      onTime: 30,
      eligible: 36,
      meetsTarget: false,
    });
    await page.locator('#test-policy').click();
    const nearest = page.locator('#policy-nearest summary');
    const tickets = ['T-2605-031', 'T-2605-024', 'T-2605-017'];
    await expect(nearest.locator('bdi')).toHaveText(tickets);
    await expect(nearest.locator('span')).toHaveText([
      '1 min earlier',
      '6 min earlier',
      '11 min earlier',
    ]);
    await accessible(page);
    await page.getByRole('button', { name: 'Try 71 min' }).press('Enter');
    const score = page.locator('.rule-score');
    await expect(score).toBeFocused();
    await expect(score.locator('dd strong')).toHaveText(['83.3%', '91.7%']);
    await expect(score).toContainText('33 / 36');
    await expect(score).toContainText('Met the target of 90%');
    await expect(nearest).toHaveCount(0);
    await expect(page.locator('#policy-changes summary bdi')).toHaveText(tickets.toReversed());
    await page.keyboard.press('Escape');
    expect(await exportMay(page)).toBe(before);
  });

  test('Arabic and Persian digits, invalid settings and manual copy on a small screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await stubClipboard(page, 'deny');
    await page.goto(base() + '/?source=sample');
    await page.locator('#language').click();
    await page.locator('#test-policy').click();
    const target = page.locator('#policy-target');
    const limit = page.locator('#policy-limit');
    const copy = page.locator('#policy-link');
    await target.fill('٩٥٫٥');
    await limit.fill('۱۴۴۱');
    await expect(target).toHaveAccessibleDescription('عدد صحيح من 1 إلى 100.');
    await expect(limit).toHaveAccessibleDescription('عدد صحيح من 1 إلى 1440.');
    await expect(copy).toHaveCount(0);
    await expect(page.locator('#policy-result')).toHaveCount(0);
    await target.fill('٩٥');
    await limit.fill('۷۱');
    await expect(page.locator('.rule-score')).toContainText('88 / 92');
    await page.locator('#policy-cancelled').check();
    await expect(page.locator('.rule-score')).toContainText('88 / 100');
    await expect(page.locator('.rule-bound')).toContainText('فسيبقى النقص 3');
    await expect(page.locator('#policy-try')).toHaveCount(0);
    await page.setViewportSize({ width: 320, height: 280 });
    await copy.click();
    const manual = page.locator('dialog input[readonly]');
    const url = base() + '/#policy/2026-06/95/71/count';
    await expect(manual).toHaveValue(url);
    await expect(manual).toBeFocused();
    await expect(manual).toBeInViewport({ ratio: 1 });
    await expect(manual).toHaveJSProperty('selectionStart', 0);
    await expect(manual).toHaveJSProperty('selectionEnd', url.length);
    await accessible(page);
    await page.locator('#policy-reset').click();
    await expect(target).toBeFocused();
    await expect(target).toHaveValue('90');
    await expect(limit).toHaveValue('60');
    await expect(page.locator('#policy-cancelled')).not.toBeChecked();
    await expect(manual).toHaveCount(0);
    await page.goto(url);
    await expect(page.locator('.rule-score')).toContainText('88 / 100');
    await expect(target).toHaveValue('95');
    await expect(limit).toHaveValue('71');
    await expect(page.locator('#policy-cancelled')).toBeChecked();
  });

  test('a rule link waits for an open draft and excludes its text and the query string', async ({
    page,
  }) => {
    await stubClipboard(page, 'allow');
    await page.goto(base() + '/?source=sample');
    await page.locator('#review').click();
    await page.locator('[value="flagged"]').check();
    await page.locator('#note').fill('Sample draft');
    await followLink(page, '#policy/2026-04');
    await expect(page.locator('#note')).toHaveValue('Sample draft');
    await expect(page.locator('#period')).toHaveValue('2026-06');
    await page.keyboard.press('Escape');
    await expect(page.locator('.rule-score')).toContainText('No eligible tickets');
    await page.locator('#policy-cancelled').check();
    await expect(page.locator('.rule-score')).toContainText('0 / 8');
    await expect(page.locator('#policy-nearest')).toHaveCount(0);
    await expect(page.locator('#policy-try')).toHaveCount(0);
    await expect(page.locator('#policy-changes summary strong')).toHaveText(
      Array(8).fill('Counted miss'),
    );
    await expect(page.locator('body')).not.toHaveAttribute('data-copied');
    await page.locator('#policy-link').click();
    await expect(page.locator('#policy-link')).toContainText('Link copied');
    await expect(page.locator('body')).toHaveAttribute(
      'data-copied',
      base() + '/#policy/2026-04/90/original/count',
    );
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(base() + '/?source=sample');
    await page.locator('#period').selectOption('2026-06');
    await page.locator('#review').click();
    await expect(page.locator('#note')).toHaveValue('Sample draft');
    await expect(page.locator('[value="flagged"]')).toBeChecked();
  });

  test('choosing April in comparison overrides a queued link to May', async ({ page }) => {
    await page.goto(base());
    await page.locator('#compare').click();
    await followLink(page, '#policy/2026-05');
    await expect(page.locator('#period')).toHaveValue('2026-06');
    await page.locator('[data-period="2026-04"]').click();
    await expect(page.locator('[data-ticket]')).toHaveCount(8);
    await expect(page.locator('#period')).toHaveValue('2026-04');
    await expect(page).toHaveURL(base() + '/');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  });

  if (mode === 'client') {
    test('loading a linked report blocks stale comparisons and opens only the rule', async ({
      page,
    }) => {
      await page.goto(base());
      await expect(page.locator('#compare')).toBeEnabled();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/graphql',
        async (route) => {
          await gate;
          await route.continue();
        },
        { times: 1 },
      );
      try {
        await followLink(page, '#policy/2026-05/90/71/exclude');
        await expect(page.locator('#period')).toHaveValue('2026-05');
        await expect(page.locator('#compare')).toBeDisabled();
        await expect(page.locator('dialog')).toHaveCount(0);
        await expect(page.locator('[data-ticket]')).toHaveCount(0);
      } finally {
        release();
      }
      await expect(page.locator('[data-ticket]')).toHaveCount(40);
      await expect(page.locator('dialog[open]')).toHaveCount(1);
      await expect(page.locator('#policy-limit')).toHaveValue('71');
      await expect(page.locator('.rule-score')).toContainText('33 / 36');
      await page.keyboard.press('Escape');
      await page.locator('#compare').click();
      await expect(page.locator('#panel-title')).toHaveText('Compare months');
      await expect(page.locator('dialog[open]')).toHaveCount(1);
    });
  }
});
