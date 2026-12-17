import { expect, test } from '@playwright/test';
import { accessible, eachBuild } from './builds.js';

eachBuild((_mode, base) => {
  test('the arc uses counts, and the 90% marker stays put when the decision changes', async ({
    page,
    browserName,
  }) => {
    await page.goto(base());
    const meter = page.locator('.rate-gauge');
    await expect(meter).toHaveAttribute('aria-hidden', 'true');
    for (const [period, done, eligible] of [
      ['06', 85, 92],
      ['05', 30, 36],
    ] as const) {
      await page.locator('#period').selectOption('2026-' + period);
      const fill = meter.locator('[stroke-dasharray]');
      await expect(fill).toHaveAttribute('stroke-dasharray', `${(100 * done) / eligible} 100`);
      await expect(meter.locator('g[transform]')).toHaveAttribute(
        'transform',
        'rotate(162 160 151)',
      );
    }
    // A forced-color user should still see three distinct ticket shapes.
    if (browserName === 'chromium') {
      await page.emulateMedia({ forcedColors: 'active' });
      const shape = (outcome: string) =>
        page
          .locator('.matrix button.' + outcome)
          .first()
          .evaluate((button) => {
            const tile = getComputedStyle(button, '::before');
            return { border: tile.borderTopStyle, fill: tile.backgroundImage.split('(')[0] };
          });
      await page.locator('#period').selectOption('2026-06');
      await expect(page.locator('.matrix button')).toHaveCount(100);
      expect(await shape('on_time')).toEqual({ border: 'solid', fill: 'none' });
      expect(await shape('late')).toEqual({ border: 'solid', fill: 'radial-gradient' });
      expect(await shape('cancelled')).toEqual({ border: 'solid', fill: 'linear-gradient' });
    }
    await page.locator('#period').selectOption('2026-04');
    await expect(page.locator('.comparison')).toContainText('No eligible tickets');
    await expect(meter).toHaveCount(0);
  });

  test('phone menu isolates the report and returns focus on exit', async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base());
    await expect(page.locator('.score')).toHaveText('92.4%');
    const tools = page.locator('.report-tools');
    await expect(tools).toHaveCSS('display', 'grid');
    await expect(tools.locator('#review')).toHaveCSS('grid-column', '1 / -1');
    const menu = page.locator('.menu-trigger');
    const dialog = page.locator('dialog.menu-sheet');
    const close = dialog.locator('.nav-head button');
    for (const ar of [false, true]) {
      if (ar) await page.locator('#language').click();
      await menu.press('Enter');
      await expect(close).toBeFocused();
      await expect(dialog.locator('#navigation')).toHaveAccessibleName(
        ar ? 'التنقل في التقرير' : 'Report navigation',
      );
      await accessible(page);
      await page.keyboard.press('Shift+Tab');
      expect(
        await page.locator('main :focus, .utilities :focus, .menu-trigger:focus').count(),
      ).toBe(0);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(menu).toBeFocused();

      // The same point over a real ticket now hits only the modal backdrop.
      const tile = await page.locator('[data-ticket]').last().boundingBox();
      expect(tile).not.toBeNull();
      await menu.click();
      await expect(close).toBeFocused();
      await page.mouse.click(tile!.x + 5, tile!.y + 5);
      await expect(page.locator('dialog')).toHaveCount(0);
      await expect(menu).toBeFocused();
      await menu.click();
      await dialog.getByRole('button', { name: ar ? 'سجل التذاكر' : 'Ticket log' }).click();
      await expect(page.locator('#ticket-log')).toBeFocused();
      await expect(dialog).toHaveCount(0);
      await menu.click();
      await dialog.locator('button[aria-current]').click();
      await expect(page.locator('main')).toBeFocused();

      await menu.press('Enter');
      const [reader] = await Promise.all([
        context.waitForEvent('page'),
        dialog.locator('a').click(),
      ]);
      await expect(reader).toHaveURL(base() + '/verify.html#incident');
      await expect(reader.locator('#trial')).toHaveAttribute('data-result', 'held');
      await reader.close();
      await expect(menu).toBeFocused();
    }
    await menu.click();
    await expect(close).toBeFocused();
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#navigation')).toBeVisible();
    await page.locator('#period').selectOption('2026-05');
    await expect(page.locator('.score')).toHaveText('83.3%');
    await page.setViewportSize({ width: 320, height: 650 });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('dialog')).toHaveCount(0);
  });
});
