import { expect, test } from '@playwright/test';
import { eachBuild } from './builds.js';

eachBuild((_mode, base) => {
  test('print preview keeps the review active and a queued rule link waiting', async ({ page }) => {
    await page.goto(base());
    await page.locator('#review').click();
    const note = page.locator('#note');
    await note.fill('Check the source before approval');
    await page.evaluate(() => {
      window.location.hash = '#policy/2026-05';
    });
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(page.locator('dialog')).not.toHaveAttribute('open');
    await expect(page.locator('#period')).toHaveValue('2026-06');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(note).toBeFocused();
    await expect(note).toHaveValue('Check the source before approval');
    await page.keyboard.press('Escape');
    await expect(page.locator('#policy-result')).toContainText('83.3%');
  });

  test('printing uses the selected month and omits the active simulation, search and review draft', async ({
    page,
  }) => {
    await page.goto(base() + '/#policy/2026-05/90/71/exclude');
    await expect(page.locator('#policy-result')).toContainText('91.7%');
    const brief = page.locator('.monthly-brief');
    await expect(brief).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('dialog')).toBeHidden();
    await expect(brief).toContainText('83.3%');
    await expect(brief).toContainText('90% target missed');
    await expect(brief).toContainText('sla-review-2026-05.json');
    await expect(brief.locator('tbody td:last-child')).toHaveText(['1 min', '6 min', '11 min']);
    await expect(brief).not.toContainText('91.7%');

    await page.emulateMedia({ media: null });
    await page.keyboard.press('Escape');
    await page.locator('#search').fill('empty results');
    await expect(page.locator('.no-match')).toBeVisible();
    await page.locator('#review').click();
    await page.locator('#note').fill('Draft for a different audience');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('main')).toBeHidden();
    await expect(page.locator('dialog')).toBeHidden();
    await expect(brief).toContainText('30 of 36 eligible');
    await expect(brief).not.toContainText('Draft for a different audience');

    await page.emulateMedia({ media: null });
    await expect(page.locator('#note')).toHaveValue('Draft for a different audience');
    await page.keyboard.press('Escape');
    await page.locator('#language').click();
    await page.locator('#period').selectOption('2026-04');
    await expect(page.getByRole('button', { name: 'طباعة ملخّص الشهر' })).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(brief).toHaveCSS('direction', 'rtl');
    await expect(brief.locator('h2').first()).toHaveText('عدد التذاكر المشمولة صفر');
    await expect(brief).toContainText('بلغ عدد تذاكر الشهر 8 وكلها ملغاة');
    await expect(brief).toContainText('فتعذر حساب النسبة وتحديد ما إذا تحقق المستهدف');
    await expect(brief.locator('tbody tr')).toHaveCount(8);
    await expect(brief).toContainText('sla-review-2026-04.json');
    await expect(brief).not.toContainText('%');
  });
});
