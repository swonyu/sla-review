import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { accessible, eachBuild } from './builds.js';

async function note(page: Page, cutoff: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#handover-file').press('Enter'),
  ]);
  expect(file.suggestedFilename()).toBe(`july-handover-${cutoff}.txt`);
  const text = await readFile(await file.path(), 'utf8');
  expect(text).toContain('Hold the original export');
  expect(text).toContain('أوقف نشر الملف الأصلي');
  expect(text).toContain('T-2607-001');
  expect(text).toContain('8/9 (88.9%)');
  expect(text).toContain('9/10 (90.0%)');
  expect(text).toContain('cannot prove which query ran');
  // An LTR prefix keeps the ISO timestamp in order in an Arabic paragraph.
  expect(text).toContain('(UTC 2026-06-30T21:00:00.000Z)');
  return text;
}

eachBuild((_mode, base) => {
  test('the July cutoff changes the test result, never the original', async ({ page, context }) => {
    await page.goto(base() + '/verify.html#incident');
    await expect(page.locator('#check-incident')).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveTitle('July incident · SLA Review');
    const original = page.locator('.case-evidence');
    const outcome = page.locator('#trial');
    await expect(original.locator('.case-finding')).toContainText(['88.9%', '90.0%']);
    await expect(original.locator('time')).toContainText(/30 Jun.*21:00 UTC.*1 Jul.*00:00 Riyadh/);
    const before = await original.innerText();
    await expect(outcome).toHaveAttribute('data-result', 'held');
    await expect(outcome).toContainText('10 rows · 8/9 (88.9%)');
    await accessible(page);
    const requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().startsWith('http')) requests.push(new URL(req.url()).pathname);
    });
    await context.setOffline(true);
    const gap = await note(page, 'after');
    expect(gap).toContain('closedAt > 2026-06-30T21:00:00.000Z');
    await page.locator('input[value=after]').press('ArrowDown');
    await expect(outcome).toHaveAttribute('data-result', 'mixed');
    await expect(outcome.getByRole('status')).toContainText('T-2607-001');
    await expect(outcome.getByRole('status')).toContainText('T-2608-001');
    await expect(outcome).toContainText('11 rows · No valid rate');
    await expect(outcome).not.toContainText('%');
    const utc = await note(page, 'utc');
    expect(utc).toContain('No rate calculated');
    expect(utc).toContain('لم تُحسب النسبة');
    expect(utc).toContain('T-2608-001');
    await page.locator('input[value=utc]').press('ArrowDown');
    await expect(outcome).toHaveAttribute('data-result', 'verified');
    await expect(outcome).toContainText('11 rows · 9/10 (90.0%)');
    await outcome.locator('summary').press('Enter');
    const condition =
      'closedAt >= 2026-06-30T21:00:00.000Z AND closedAt < 2026-07-31T21:00:00.000Z';
    await expect(outcome.locator('details code')).toHaveText(condition);
    const match = await note(page, 'riyadh');
    expect(match).toContain('matches the source for all 11');
    expect(match).toContain(condition);
    expect(match).not.toContain('T-2608-001');
    expect(await original.innerText()).toBe(before);
    expect(requests).toEqual([]);
  });

  test('Arabic ticket detail, back and print preserve the chosen cutoff', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(base() + '/verify.html#source');
    await page.locator('#check-incident').press('Enter');
    await page.locator('input[value=riyadh]').check();
    await page.locator('#language').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('90%');
    const trigger = page.locator('#inspect-july');
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'T-2607-001' });
    await expect(dialog).toContainText('عند نهاية المهلة بالضبط');
    await expect(dialog.locator('[data-record=evidence]')).toHaveAttribute('data-absent', 'true');
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page).toHaveURL(base() + '/verify.html#incident');
    await trigger.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(page.locator('#trial')).toHaveAttribute('data-result', 'verified');
    await expect(page.locator('.case-gap time')).toContainText(
      /30 يونيو.*21:00 UTC.*1 يوليو.*00:00 الرياض/,
    );
    await page.locator('#theme').click();
    await accessible(page);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await page.locator('#trial summary').press('Enter');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
    await page.locator('#trial summary').press('Enter');
    await page.setViewportSize({ width: 1080, height: 800 });
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.case-tools')).toBeHidden();
    await expect(page.locator('#trial .filter-print')).toBeVisible();
    await expect(page.locator('.case-trial label:visible')).toHaveCount(1);
    await page.emulateMedia({ media: 'screen' });
    await page.locator('#check-source').click();
    await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'match');
    await page.locator('#check-incident').click();
    await expect(page.locator('#trial')).toHaveAttribute('data-result', 'held');
  });
});
