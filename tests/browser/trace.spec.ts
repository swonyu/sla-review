import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readSource } from '../../scripts/audit.mjs';
import { reconcile } from '../../scripts/reconcile.js';
import { accessible, eachBuild } from './builds.js';

const deadline = (ar: boolean) => (ar ? 'عند نهاية المهلة بالضبط' : 'Exactly on the deadline');

async function checkDownload(page: Page, button: string, example: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.locator(button).press('Enter'),
  ]);
  expect(file.suggestedFilename()).toBe(example);
  expect(await readFile(await file.path())).toEqual(await readFile('examples/' + example));
}

async function expectInstant(record: Locator, iso: string) {
  await expect(record.locator('time[datetime="' + iso + '"]')).toBeVisible();
  await expect(record.locator('code').filter({ hasText: iso })).toBeVisible();
}

async function openTrace(page: Page, id: string) {
  const trigger = page.locator('li button[data-trace="' + id + '"]');
  await expect(trigger).toHaveAccessibleName(new RegExp(id));
  await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName(id);
  await expect(dialog.locator('#panel-title')).toHaveText(id);
  await expect(page.locator('dialog:modal')).toHaveCount(1);
  const bounds = page.locator('html, dialog, .panel-content, [data-record]');
  expect(
    await bounds.evaluateAll((nodes) => nodes.every((el) => el.scrollWidth <= el.clientWidth)),
  ).toBe(true);
  return {
    source: dialog.locator('[data-record=source]'),
    evidence: dialog.locator('[data-record=evidence]'),
    async escape() {
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    },
  };
}

test.use({ viewport: { width: 320, height: 568 } });

eachBuild((_mode, base) => {
  test.beforeEach(async ({ page, context }) => {
    await page.goto(base() + '/verify.html#export');
    await page.locator('#check-source').click();
    await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'match');
    // Load the Arabic and Latin fonts before disconnecting.
    for (const language of ['ar', 'en']) {
      await page.locator('#language').click();
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      await page.evaluate(() => document.fonts.ready);
    }
    await context.setOffline(true);
  });

  test('the sample downloads and midnight trace follow the current omission', async ({ page }) => {
    await checkDownload(page, '#save-source', 'july.json');
    await checkDownload(page, '#save-export', 'july-report.json');
    await page.locator('#omit-midnight').press('Enter');
    await checkDownload(page, '#save-source', 'july.json');
    await checkDownload(page, '#save-export', 'july-missing-midnight.json');

    for (const ar of [false, true]) {
      if (ar) await page.locator('#language').click();
      const trace = await openTrace(page, 'T-2607-001');
      await expectInstant(trace.source, '2026-06-30T20:00:00.000Z');
      await expectInstant(trace.source, '2026-06-30T21:00:00.000Z');
      const closed = trace.source.locator('time[datetime="2026-06-30T21:00:00.000Z"]');
      await expect(closed).toContainText(ar ? /1 يوليو/ : /1 Jul/);
      await expect(closed).toContainText('00:00:00.000');
      await expect(trace.source).toContainText(deadline(ar));
      await expect(trace.evidence).toHaveAttribute('data-absent', 'true');
      await expect(trace.evidence).toContainText(
        ar ? 'لا يوجد سجل لهذه التذكرة' : 'No entry for this ticket',
      );
      await expect(trace.evidence.locator('time, code')).toHaveCount(0);
      if (ar) await accessible(page);
      await trace.escape();
    }
    await page.locator('#omit-midnight').press('Enter');
    await page.goForward();
    await page.locator('#omit-midnight').press('Enter');
    await expect(page.locator('[data-trace]')).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goBack();
    await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'mismatch');
    await page.locator('#choose-pair').press('Enter');
    await expect(page.locator('[data-trace], [data-record]')).toHaveCount(0);
    await page.locator('#sample-pair').press('Enter');
    await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'match');
    await expect(page.locator('[data-trace]')).toHaveCount(0);
  });

  test('the source comparison shows a single microsecond in English and Arabic', async ({
    page,
  }) => {
    const { tickets } = readSource(await readFile('examples/july.json'));
    const id = 'T-2607-003';
    const row = tickets.find((ticket) => ticket.id === id)!;
    row.closedAt = '2026-07-03T10:30:00.000001Z';
    const source = Buffer.from(JSON.stringify(tickets));
    row.closedAt = '2026-07-03T10:30:00.000Z';
    const evidence = Buffer.from(JSON.stringify(await reconcile(tickets)));
    await page.locator('#choose-pair').click();
    for (const ar of [false, true]) {
      if (ar) await page.locator('#language').click();
      for (const [name, buffer] of [
        ['source', source],
        ['evidence', evidence],
      ] as const) {
        await page
          .locator('#' + name + '-file')
          .setInputFiles({ name: name + '.json', mimeType: 'application/json', buffer });
      }
      const trace = await openTrace(page, id);
      await expectInstant(trace.source, '2026-07-03T10:30:00.000001Z');
      await expect(trace.source).toContainText('00:30:00.000001');
      await expect(trace.source.locator('.trace-deadline')).toContainText('00:00:00.000001');
      await expect(trace.evidence.locator('.trace-deadline')).toHaveText(deadline(ar));
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('Back keeps the local files until the comparison closes', async ({ page }) => {
    // Rebuild the SQL export so both files are valid even though their outcomes differ.
    const original = 'examples/july.json';
    const { tickets } = readSource(await readFile(original));
    const id = 'T-2607-003';
    tickets.find((row) => row.id === id)!.closedAt = '2026-07-03T10:30:00.000Z';
    const buffer = Buffer.from(JSON.stringify(await reconcile(tickets)));
    const downloads: string[] = [];
    const requests: string[] = [];
    page.on('download', (file) => downloads.push(file.suggestedFilename()));
    page.on('request', (request) => requests.push(request.method()));
    await page.locator('#choose-pair').click();
    const save = page.locator('#save-source, #save-export, a[download]');
    await expect(save).toHaveCount(0);
    for (const ar of [false, true]) {
      if (ar) await page.locator('#language').click();
      await page.locator('#source-file').setInputFiles(original);
      await page.locator('#evidence-file').setInputFiles({
        name: 'changed.json',
        mimeType: 'application/json',
        buffer,
      });
      await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'mismatch');
      await expect(save).toHaveCount(0);
      const trace = await openTrace(page, id);
      await expect(save).toHaveCount(0);
      await expectInstant(trace.source, '2026-07-03T10:30:00.001Z');
      await expectInstant(trace.evidence, '2026-07-03T10:30:00.000Z');
      await expect(trace.source).toContainText(
        ar ? 'تجاوزت المهلة بجزء من ألف من الثانية' : '1 ms late',
      );
      await expect(trace.evidence).toContainText(deadline(ar));
      const changed = ar ? 'مختلف' : 'Changed';
      await expect(page.locator('dialog .trace-change')).toHaveText([changed, changed]);
      if (!ar) {
        await accessible(page);
        await trace.escape();
        await page.locator('#clear-pair').click();
        await expect(page.locator('[data-trace], [data-record]')).toHaveCount(0);
      }
    }
    expect(await page.evaluate(() => history.state)).toEqual({ slaTrace: true });
    expect(page.url()).toBe(base() + '/verify.html#source');
    await page.goBack();
    await expect(page.locator('dialog')).toHaveCount(0);
    await expect(page.locator('[data-trace]')).toBeFocused();
    await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'mismatch');
    await page.goForward();
    await expect(page.getByRole('dialog')).toHaveAccessibleName(id);
    await page.goBack();
    await expect(page.locator('[data-trace]')).toBeFocused();
    await page.goBack();
    await expect(page.locator('#proof-result')).toBeVisible();
    await expect(page.locator('dialog, [data-trace]')).toHaveCount(0);
    await page.goForward();
    await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'match');
    await expect(page.locator('dialog, [data-trace], #clear-pair')).toHaveCount(0);
    expect(downloads).toEqual([]);
    expect(requests).toEqual([]);
  });
});
