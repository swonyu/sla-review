import { expect, test, type Locator, type Page } from '@playwright/test';
import { eachBuild } from './builds.js';

test.use({ viewport: { width: 320, height: 280 } });

async function checkReachable(page: Page, target: Locator) {
  const dialog = page.getByRole('dialog');
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator('#panel-title')).not.toBeInViewport();
  const scrollers = await dialog.evaluate(
    (root) =>
      [root, ...root.querySelectorAll('*')].filter(
        (el) =>
          el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY),
      ).length,
  );
  expect(scrollers).toBe(1);
  expect(
    await page
      .locator('dialog, .panel, .panel-content')
      .evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth)),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

eachBuild((_mode, base) => {
  test.beforeEach(async ({ page }) => {
    await page.goto(base());
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
  });

  test('Tab brings the last month into view with enlarged text', async ({ page }) => {
    await page.locator('#language').click();
    await page.locator('#compare').click();
    await page.locator('[data-period="2026-05"]').press('Tab');
    const april = page.locator('[data-period="2026-04"]');
    await expect(april).toBeFocused();
    await checkReachable(page, april);
  });

  test('End reveals the closing timestamp in a short ticket dialog', async ({ page }) => {
    await page.locator('[data-ticket="T-2606-001"]').press('Enter');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('region').press('End');
    const closed = dialog.getByText('2026-05-31T21:00:00.000Z', { exact: true });
    await checkReachable(page, closed);
  });

  test('a preview keeps the intended ticket under a stationary pointer', async ({ page }) => {
    const first = page.locator('[data-ticket="T-2606-001"]');
    await first.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    const { x, y, width, height } = (await first.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await expect.soft(page.locator('.matrix-caption .preview')).toContainText('T-2606-001');
    // A locator click would follow the button if the preview moved the grid.
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByRole('dialog')).toHaveAccessibleName('T-2606-001');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
});
