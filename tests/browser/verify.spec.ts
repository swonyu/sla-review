import { expect, test, type Page } from '@playwright/test';
import { accessible, eachBuild } from './builds.js';

async function verdictInView(page: Page) {
  const result = page.locator('#proof-result');
  await expect(result).toBeFocused();
  await expect(result.getByRole('heading')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

eachBuild((_mode, base) => {
  test('one millisecond changes the ticket outcome in both languages', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 280 });
    await page.goto(base() + '/verify.html');
    const result = page.locator('#proof-result');
    const button = page.locator('#sample-change');
    await expect(result).toContainText('9 / 11 ≈ 81.8%');
    await expect(result).toContainText('9 / 10 = 90.0%');
    await accessible(page);
    for (const arabic of [false, true]) {
      if (arabic) await page.locator('#language').click();
      await expect(page.locator('html')).toHaveAttribute('dir', arabic ? 'rtl' : 'ltr');
      await button.press('Enter');
      await verdictInView(page);
      await expect(result.locator('[data-problem=outcome] h2')).toContainText('T-2607-003');
      await expect(result.locator('dd')).toHaveText(
        arabic ? ['متأخرة', 'ضمن المهلة'] : ['Late', 'On time'],
      );
      if (arabic) await accessible(page);
      await page.keyboard.press('Tab');
      await expect(button).toBeFocused();
      await page.keyboard.press('Enter');
      await verdictInView(page);
      await expect(result.locator('strong bdi[dir=ltr]')).toHaveText('90%');
      await expect(result).toContainText('9 / 10 = 90.0%');
    }
  });

  test('the independent page opens actual exports after going offline', async ({
    page,
    context,
  }) => {
    await page.goto(base());
    const downloads: string[] = [];
    for (const month of ['06', '05', '04']) {
      await page.locator('#period').selectOption('2026-' + month);
      await expect(page.locator('[data-ticket="T-26' + month + '-001"]')).toHaveCount(1);
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#export').click(),
      ]);
      downloads.push(await file.path());
    }
    const [reader] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Verify export in a new tab' }).click(),
    ]);
    await expect(reader).toHaveURL(base() + '/verify.html');
    const result = reader.locator('#proof-result');
    await expect(result).toContainText('July');
    await reader.evaluate(() => document.fonts.ready);
    await context.setOffline(true);
    const requests: string[] = [];
    reader.on('request', (request) => requests.push(request.method()));
    const expected = ['85 / 92 ≈ 92.4%', '30 / 36 ≈ 83.3%', 'No eligible tickets'];
    for (const [index, path] of downloads.entries()) {
      const [choice] = await Promise.all([
        reader.waitForEvent('filechooser'),
        reader.locator('#select-proof').click(),
      ]);
      await choice.setFiles(path);
      await expect(result).toContainText(expected[index]);
      await verdictInView(reader);
    }
    await expect(result).not.toContainText('%');
    await reader.locator('#use-sample').click();
    await expect(result).toContainText('July');
    expect(requests).toEqual([]);
  });

  test('failed, oversized and delayed reads keep file details out of the page', async ({
    page,
  }) => {
    await page.goto(base() + '/verify.html');
    const result = page.locator('#proof-result');
    const send = (name: string, buffer: Buffer) =>
      page.locator('#choose-proof').setInputFiles({
        name,
        mimeType: 'application/json',
        buffer,
      });
    const name = 'SAMPLE_FILENAME.json';
    await send(name, Buffer.alloc(1_000_001));
    await expect(result.locator('[data-problem=size]')).toBeVisible();
    await send(name, Buffer.from('{"extra":"SAMPLE_CONTENT"}'));
    await expect(result.locator('[data-problem=format]')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/SAMPLE_FILENAME|SAMPLE_CONTENT/);
    // Hold a read open. Returning to the example must invalidate that request.
    await page.evaluate(() => {
      File.prototype.arrayBuffer = () =>
        new Promise<ArrayBuffer>((_, reject) => {
          document.addEventListener('finish-read', () => reject(new Error('SAMPLE_ERROR')), {
            once: true,
          });
        });
    });
    await send(name, Buffer.from('[]'));
    await expect(result).toContainText('Checking');
    await page.locator('#use-sample').click();
    await page.evaluate(() => document.dispatchEvent(new Event('finish-read')));
    await expect(result).toContainText('July');
    await send(name, Buffer.from('[]'));
    await expect(result).toContainText('Checking');
    await page.evaluate(() => document.dispatchEvent(new Event('finish-read')));
    await expect(result.locator('[data-problem=read]')).toBeVisible();
    await expect(page.locator('body')).not.toContainText(/SAMPLE_FILENAME|SAMPLE_ERROR/);
  });
});
