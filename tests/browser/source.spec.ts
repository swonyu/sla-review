import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { reconcile } from '../../scripts/reconcile.js';
import { accessible, eachBuild } from './builds.js';

const source = 'examples/july.json';
const complete = 'examples/july-report.json';
const omitted = 'examples/july-missing-midnight.json';

const jsonFile = (value: unknown) => ({
  name: 'SAMPLE_FILENAME.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(value)),
});

async function fitsScreen(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

async function expectOmission(result: Locator) {
  await expect(result).toHaveAttribute('data-status', 'mismatch');
  await expect(result.locator('[data-side=source]')).toContainText('90.0%');
  await expect(result.locator('[data-side=evidence]')).toContainText('88.9%');
  await expect(result.getByRole('listitem')).toHaveText(['T-2607-001']);
}

// Pause a real read after its bytes arrive, so it finishes after the next user action.
async function delayRead(page: Page, pick: () => Promise<void>, fail = false) {
  const gate = await page.evaluateHandle((reject) => {
    const read = File.prototype.arrayBuffer;
    let resume: () => void;
    File.prototype.arrayBuffer = async function () {
      File.prototype.arrayBuffer = read;
      const bytes = await read.call(this);
      await new Promise<void>((resolve) => {
        resume = resolve;
      });
      if (reject) throw new Error('Cannot read this file');
      return bytes;
    };
    return { ready: () => Boolean(resume), finish: () => resume() };
  }, fail);
  await pick();
  await expect.poll(() => gate.evaluate((read) => read.ready())).toBe(true);
  return () =>
    gate.evaluate(async (read) => {
      read.finish();
      // Give a stale result a chance to render before asserting the current state.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
}

function delayOmittedFile(page: Page) {
  return delayRead(page, () => page.locator('#evidence-file').setInputFiles(omitted));
}

eachBuild((_mode, base) => {
  test('the midnight omission can be found and restored in both languages', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base() + '/verify.html#source');
    const result = page.locator('#source-result');
    const toggle = page.locator('#omit-midnight');
    await expect(result).toHaveAttribute('data-status', 'match');
    for (const dir of ['ltr', 'rtl']) {
      if (dir === 'rtl') await page.locator('#language').click();
      await expect(page.locator('html')).toHaveAttribute('dir', dir);
      await toggle.press('Enter');
      await expectOmission(result);
      if (dir === 'rtl') {
        await expect(result.locator('[data-side]')).toContainText([
          '9 من أصل 10 تذاكر مشمولة',
          '8 من أصل 9 تذاكر مشمولة',
        ]);
      }
      await expect(result).toBeFocused();
      const missing = dir === 'rtl' ? /تذاكر لم تظهر/ : /Missing from export/;
      await expect(result.getByRole('heading', { name: missing })).toBeVisible();
      await fitsScreen(page);
      await accessible(page);
      await toggle.press('Enter');
      await expect(result).toHaveAttribute('data-status', 'match');
      await expect(result).not.toContainText('T-2607-001');
      await expect(result.locator('[data-side=evidence]')).toContainText('90.0%');
    }
    await page.locator('#check-export').click();
    await expect(page).toHaveURL(base() + '/verify.html#export');
    await expect(page.locator('#proof-result')).toBeVisible();
    await page.locator('#check-source').click();
    await expect(page).toHaveURL(base() + '/verify.html#source');
    await expect(result).toBeVisible();
  });

  test('local files compare offline without exposing invalid input', async ({ page, context }) => {
    await page.goto(base() + '/verify.html#source');
    await page.locator('#choose-pair').click();
    const result = page.locator('#source-result');
    const original = page.locator('#source-file');
    const evidence = page.locator('#evidence-file');
    await expect(page.getByRole('button', { name: 'Choose source' })).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    await context.setOffline(true);
    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.method()));
    for (const [name, file] of [
      ['Choose source', source],
      ['Choose export', omitted],
    ]) {
      const [picker] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByRole('button', { name }).press('Enter'),
      ]);
      await picker.setFiles(file);
    }
    await expectOmission(result);
    for (const [input, problem, replacement] of [
      [evidence, 'format', complete],
      [original, 'ticket', source],
    ] as const) {
      await input.setInputFiles(jsonFile([{ id: 'SAMPLE_CONTENT' }]));
      await expect(result).toHaveAttribute('data-problem', problem);
      await expect(result.locator('[data-side]')).toHaveCount(0);
      await expect(page.locator('body')).not.toContainText(/SAMPLE_FILENAME|SAMPLE_CONTENT/);
      await expect(input).toHaveValue('');
      await input.setInputFiles(replacement);
      await expect(result).toHaveAttribute('data-status', 'match');
    }
    await page.locator('#sample-pair').click();
    await expect(page.locator('#omit-midnight')).toBeVisible();
    expect(requests).toEqual([]);
  });

  test('a single ticket and a rounded 90.0% miss are labelled on both sides', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base() + '/verify.html#source');
    await page.locator('#choose-pair').click();
    // All took 60 minutes. Of 1,000 tickets, 899 met the limit, 100 were late and one was cancelled.
    const [ticket] = JSON.parse(await readFile(source, 'utf8'));
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      ...ticket,
      id: 'T-2607-' + String(i).padStart(3, '0'),
      limitMinutes: i < 899 ? 60 : 59,
      cancelled: i === 999,
    }));
    const sides = page.locator('#source-result [data-side]');
    for (const batch of [rows.slice(-1), rows]) {
      await page.locator('#source-file').setInputFiles(jsonFile(batch));
      await page.locator('#evidence-file').setInputFiles(jsonFile(await reconcile(batch)));
      await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'match');
      for (const ar of [false, true]) {
        if (batch.length === 1) {
          const count = ar ? /عدد التذاكر 1$/ : /\b1 ticket$/;
          await expect(sides.locator('p')).toContainText([count, count]);
        } else {
          const count = ar ? '899 من أصل 999' : '899 of 999';
          const reason = ar
            ? 'أقل من المستهدف البالغ 90% قبل التقريب'
            : 'Below the target of 90% before rounding';
          await expect(sides).toContainText([count, count]);
          await expect(sides.locator('strong')).toHaveText(['90.0%', '90.0%']);
          const labels = sides.locator('p').filter({ hasText: reason });
          await expect(labels.locator('bdi[dir=ltr]')).toHaveText(['90%', '90%']);
        }
        await fitsScreen(page);
        await page.locator('#language').click();
      }
      await page.locator('#clear-pair').click();
    }
  });

  test('a pending comparison respects keyboard navigation between file pickers', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 620 });
    await page.goto(base() + '/verify.html#source');
    await page.locator('#language').click();
    await page.locator('#choose-pair').press('Enter');
    const result = page.locator('#source-result');
    const original = page.locator('.pair-files button').first();
    const evidence = page.locator('.pair-files button').last();
    async function pick(file: string) {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.keyboard.press('Enter'),
      ]);
      await chooser.setFiles(file);
    }
    await expect(original).toBeFocused();
    await pick(source);
    await expect(page.locator('#source-status')).toHaveText('اختير الملف');
    await page.keyboard.press('Tab');
    await expect(evidence).toBeFocused();
    await pick(complete);
    await expect(result).toHaveAttribute('data-status', 'match');
    await expect(result).toBeFocused();

    await evidence.focus();
    const finish = await delayRead(page, () => pick(omitted));
    await page.keyboard.press('Shift+Tab');
    await expect(original).toBeFocused();
    await finish();
    await expectOmission(result);
    await expect(original).toBeFocused();

    const fail = await delayRead(page, () => pick(source), true);
    await page.keyboard.press('Tab');
    await expect(evidence).toBeFocused();
    await fail();
    await expect(result).toHaveAttribute('data-problem', 'read');
    await expect(evidence).toBeFocused();
  });

  test('an unfinished comparison never enters the example or a fresh comparison', async ({
    page,
  }) => {
    await page.goto(base() + '/verify.html#source');
    await page.locator('#choose-pair').click();
    await page.locator('#source-file').setInputFiles(source);
    const finish = await delayOmittedFile(page);
    await page.locator('#check-incident').click();
    await page.locator('input[value=utc]').check();
    await finish();
    await expect(page.locator('#trial')).toHaveAttribute('data-result', 'mixed');
    await expect(page.locator('#handover-file')).toBeVisible();
    await page.goBack();
    await expect(page.locator('#source-result')).toHaveAttribute('data-status', 'match');
    await page.locator('#choose-pair').click();
    for (const selector of ['#source-file', '#evidence-file']) {
      await expect(page.locator(selector)).toHaveValue('');
    }
  });

  test('late reads cannot replace a newer comparison or undo clearing the files', async ({
    page,
  }) => {
    await page.goto(base() + '/verify.html#source');
    await page.locator('#choose-pair').click();
    await page.locator('#source-file').setInputFiles(source);
    const evidence = page.locator('#evidence-file');
    const result = page.locator('#source-result');
    const finishOld = await delayOmittedFile(page);
    await evidence.setInputFiles(complete);
    await expect(result).toHaveAttribute('data-status', 'match');
    await finishOld();
    await expect(result).toHaveAttribute('data-status', 'match');

    const finishCleared = await delayOmittedFile(page);
    await page.locator('#clear-pair').click();
    await finishCleared();
    await expect(page.locator('#source-result[data-status]')).toHaveCount(0);
    await expect(page.locator('#source-status')).toHaveText('Original ticket array');
    await expect(page.locator('#evidence-status')).toHaveText('SLA Review evidence file');
    await evidence.setInputFiles(complete);
    await expect(page.locator('#evidence-status')).toHaveText('File selected');
    await expect(page.locator('#source-result[data-status]')).toHaveCount(0);
    await page.locator('#source-file').setInputFiles(source);
    await expect(result).toHaveAttribute('data-status', 'match');
  });
});
