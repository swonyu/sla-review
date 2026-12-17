import { hash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { FollowUp } from '../../src/shared/contract.js';
import { accessible, eachBuild } from './builds.js';

const initial: FollowUp = { team: 'reporting', task: 'exclusions', dueOn: '2026-07-10' };

async function fillAssignment(page: Page, { team, task, dueOn }: FollowUp, note: string) {
  await page.getByLabel('Responsible team').selectOption(team);
  await page.getByLabel('Task', { exact: true }).selectOption(task);
  await page.getByLabel('Due date').fill(dueOn);
  await page.getByLabel('Review note').fill(note);
}

async function juneDigest(page: Page) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#export').click(),
  ]);
  expect(file.suggestedFilename()).toBe('sla-review-2026-06.json');
  return hash('sha256', await readFile(await file.path()));
}

eachBuild((mode, base) => {
  test('a competing revision keeps the draft and completion records the latest assignment', async ({
    page,
    context,
  }) => {
    await page.goto(base());
    const original = await juneDigest(page);
    await page.locator('#review').click();
    await page.getByRole('radio', { name: 'Assign to a team' }).check();
    await fillAssignment(page, initial, 'Check all eight cancellations');
    const save = page.getByRole('button', { name: 'Save assignment' });
    await save.click();
    const history = page.getByRole('dialog').getByRole('article');
    await expect(history).toContainText('Open follow-up');

    const other = await context.newPage();
    await other.goto(base());
    const current = other.locator('.open-assignment');
    await expect(current).toContainText('Reporting');
    await expect(current).toContainText('Check cancellation exclusions');
    await expect(current.locator('time')).toHaveText('2026-07-10');
    await expect(current).not.toContainText('Check all eight cancellations');
    await other.locator('#review').click();
    for (const tab of [page, other]) {
      await tab.getByRole('button', { name: 'Update follow-up' }).click();
      await tab.getByRole('radio', { name: 'Revise assignment' }).check();
    }
    const draft = 'Check late closures instead';
    await fillAssignment(
      page,
      { team: 'operations', task: 'deadlines', dueOn: '2026-07-12' },
      draft,
    );
    await fillAssignment(
      other,
      { team: 'quality', task: 'timestamps', dueOn: '2026-07-14' },
      'Check the source times',
    );
    await other.getByRole('button', { name: 'Save assignment' }).click();
    await expect(other.locator('.history-item').first()).toContainText('Check the source times');
    await other.keyboard.press('Escape');
    expect(await juneDigest(other)).toBe(original);

    await save.click();
    await expect(page.getByRole('alert')).toContainText('A newer review exists');
    await expect(save).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.locator('#review').click();
    await page.locator('#refresh-review').click();
    await expect(history).toContainText('Check the source times');
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(page.getByLabel('Review note')).toHaveValue(draft);
    await page.getByRole('button', { name: 'Save review' }).click();
    await expect(page.getByRole('alert')).toContainText('Choose a decision');
    await page.getByRole('radio', { name: 'Revise assignment' }).check();
    await expect(page.getByLabel('Responsible team')).toHaveValue('operations');
    await expect(page.getByLabel('Task', { exact: true })).toHaveValue('deadlines');
    await expect(page.getByLabel('Due date')).toHaveValue('2026-07-12');

    await page.getByRole('radio', { name: 'Mark follow-up complete' }).check();
    await page.getByRole('textbox', { name: 'Outcome' }).fill('All timestamps match the source');
    await page.getByRole('button', { name: 'Complete follow-up' }).click();
    await expect(history.first()).toContainText('Follow-up completed');
    await page.reload();
    expect(await juneDigest(page)).toBe(original);
    await expect(page.locator('.open-assignment')).toHaveCount(0);
    await expect(page.locator('.last')).toContainText('Follow-up completed');
    await page.locator('#review').click();
    await expect(history.first()).toContainText('Follow-up completed');
    await expect(history.locator('p')).toHaveText([
      'All timestamps match the source',
      'Check the source times',
      'Check all eight cancellations',
    ]);
    const revised = ['Quality', '2026-07-14', 'Verify source timestamps'];
    await expect(history.nth(0).locator('dd')).toHaveText(revised);
    await expect(history.nth(1).locator('dd')).toHaveText(revised);
    await expect(history.nth(2).locator('dd')).toHaveText([
      'Reporting',
      '2026-07-10',
      'Check cancellation exclusions',
    ]);
  });

  test('Arabic dates reject an impossible leap day and preserve a valid one', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base());
    await page.locator('#period').selectOption('2026-05');
    await expect(page.locator('.comparison')).toContainText('83.3%');
    await page.locator('#language').click();
    await page.locator('#review').click();
    await page.getByRole('radio', { name: 'تكليف فريق بالمتابعة' }).check();
    await page.getByLabel('الفريق المسؤول').selectOption('operations');
    await page.getByLabel('المهمة').selectOption('deadlines');
    const date = page.getByLabel('تاريخ الاستحقاق');
    await date.fill('٢١٠٠-٠٢-٢٩');
    await page.getByLabel('ملاحظة المراجعة').fill('راجع أسباب التأخر');
    const save = page.getByRole('button', { name: 'حفظ التكليف' });
    await save.click();
    await expect(date).toBeFocused();
    await expect(date).toHaveAccessibleDescription(/أدخل تاريخًا ميلاديًا صحيحًا/);
    await accessible(page);
    await date.fill('٢٠٢٨-٠٢-٢٩');
    await save.press('Enter');
    await expect(page.locator('.followup-details time')).toHaveText('2028-02-29');
    await expect(page.locator('.history-item')).toContainText('متابعة مفتوحة');
  });

  if (mode === 'demo') {
    test('version 1 browser history survives the upgrade and a new assignment', async ({
      page,
    }) => {
      // Seed the previous schema on the same origin before the report opens the database.
      await page.goto(base() + '/verify.html');
      const legacy = {
        revision: 1,
        decision: 'flagged',
        note: 'راجع التذاكر الملغاة',
        createdAt: '2026-07-01T10:00:00.000Z',
      };
      const name = 'sla-review.demo.v1';
      await page.evaluate(
        ({ name, legacy }) =>
          new Promise<void>((resolve, reject) => {
            const request = indexedDB.open(name, 1);
            request.onupgradeneeded = () => {
              request.result.createObjectStore('history').put([legacy], '2026-06');
            };
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              request.result.close();
              resolve();
            };
          }),
        { name, legacy },
      );
      await page.goto(base());
      await page.locator('#review').click();
      await expect(page.locator('.history-item')).toContainText(legacy.note);
      expect(await page.evaluate(() => indexedDB.databases())).toContainEqual({ name, version: 2 });
      await page.locator('#add-review').click();
      await page.getByRole('radio', { name: 'Assign to a team' }).check();
      await fillAssignment(page, initial, 'Review cancelled tickets');
      await page.getByRole('button', { name: 'Save assignment' }).click();
      await expect(page.locator('.history-item')).toHaveCount(2);
      await page.reload();
      await page.locator('#review').click();
      await expect(page.locator('.history-item p')).toHaveText([
        'Review cancelled tickets',
        legacy.note,
      ]);
    });
  }
});
