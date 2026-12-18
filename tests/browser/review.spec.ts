import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { accessible, eachBuild } from './builds.js';

const entries = (page: Page) => page.locator('[data-ticket]');

async function draft(page: Page, note: string) {
  await page.locator('#review').click();
  await page.locator('[value="flagged"]').check();
  await page.locator('#note').fill(note);
}

eachBuild((mode, base) => {
  test('traces eligible tickets, cancellations and a real miss without altering totals', async ({
    page,
  }) => {
    await page.goto(base());
    await expect(entries(page)).toHaveCount(100);
    const license = await page.request.get(base() + '/assets/notices.txt');
    expect(license.status()).toBe(200);
    const notices = await license.text();
    const bundled = [
      '@fontsource-variable/space-grotesk',
      '@fontsource-variable/alexandria',
      '@fontsource/space-grotesk',
      '@fontsource/alexandria',
      'lucide-react',
      'react',
      'react-dom',
      'scheduler',
    ];
    if (mode === 'demo') bundled.push('idb');
    for (const name of bundled) {
      const folder = `node_modules/${name}`;
      const pkg = JSON.parse(await readFile(`${folder}/package.json`, 'utf8'));
      const body = await readFile(`${folder}/LICENSE`, 'utf8');
      expect(notices, name).toContain(
        `## ${name} - ${pkg.version} (${pkg.license})\n\n${body.trim()}`,
      );
    }
    if (mode === 'demo') {
      await expect(page.getByRole('link', { name: 'Source code' })).toHaveAttribute(
        'href',
        'https://github.com/swonyu/sla-review',
      );
    }
    await expect(page.locator('.comparison')).toContainText('92.4%');
    await expect(page.locator('.comparison')).toContainText('85.0%');
    await expect(page.locator('.comparison')).toContainText('90% target met');
    await page.locator('[data-ticket="T-2606-001"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('dialog')).toContainText('00:00');
    await expect(page.locator('dialog')).toContainText('60 min');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-ticket="T-2606-001"]')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-ticket="T-2606-002"]')).toBeFocused();
    await page.locator('[data-filter=cancelled]').click();
    await expect(page.locator('#ticket-log tbody tr')).toHaveCount(8);
    await expect(page.locator('#ticket-log tbody tr.cancelled')).toHaveCount(8);
    await page.locator('.ticket-link').first().click();
    await expect(page.locator('dialog')).toContainText(/regardless of elapsed time/);
    await page.keyboard.press('Escape');
    await page.locator('#search').fill('unknown');
    await expect(page.locator('.no-match')).toBeVisible();
    await page.locator('.no-match button').click();
    await expect(page.locator('#ticket-log tbody tr')).toHaveCount(10);
    await page.locator('#period').selectOption('2026-05');
    await expect(entries(page)).toHaveCount(40);
    await expect(page.locator('.comparison')).toContainText('83.3%');
    await expect(page.locator('.comparison')).toContainText('90% target missed');
    await page.locator('#period').selectOption('2026-04');
    await expect(entries(page)).toHaveCount(8);
    await expect(page.locator('.comparison')).toContainText('No eligible tickets');
    await expect(page.locator('.comparison')).not.toContainText('%');
    await expect(page.locator('#review')).toHaveCount(0);
  });

  test('monthly comparison distinguishes policy corrections, actual misses and empty months', async ({
    page,
  }) => {
    await page.goto(base());
    await page.locator('.exclusions').click();
    await expect(page.locator('#ticket-log tbody tr.cancelled')).toHaveCount(8);
    await page.locator('#compare').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.month-detail')).toHaveCount(3);
    await expect(dialog).toContainText('Target met');
    await expect(dialog).toContainText('Target missed');
    await expect(dialog).toContainText('No eligible tickets');
    await expect(dialog).toContainText('92.4%');
    await expect(dialog).toContainText('83.3%');
    await dialog.locator('[data-period="2026-05"]').click();
    await expect(entries(page)).toHaveCount(40);
    await expect(page.locator('#period')).toHaveValue('2026-05');
    await expect(page.locator('#ticket-log tbody tr')).toHaveCount(10);
    await page.setViewportSize({ width: 320, height: 680 });
    await page.locator('#language').click();
    await page.locator('#compare').click();
    await expect(dialog).toContainText('مقارنة الأشهر');
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.locator('[data-period="2026-04"]').click();
    await expect(entries(page)).toHaveCount(8);
    await expect(page.locator('#review')).toHaveCount(0);
  });

  test('Arabic persists at phone width and Arabic numerals find a ticket', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(base());
    await expect(entries(page)).toHaveCount(100);
    await page.locator('#language').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await page.locator('button.sort').last().click();
    await page.locator('button.sort').first().click();
    await expect(page.locator('th[aria-sort="ascending"] button.sort')).toBeVisible();
    await page.locator('#search').fill('٢٦٠٦-٠٠١');
    await expect(page.locator('.ticket-link')).toHaveText('T-2606-001');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.locator('.ticket-link').click();
    await expect(page.locator('dialog')).toContainText('التذكرة');
    await page.keyboard.press('Escape');
    await page.locator('#language').click();
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  });

  test('a keyboard can reach source times in a short Arabic ticket dialog', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(base());
    await page.locator('#language').click();
    await page.locator('[data-ticket="T-2606-001"]').click();
    const details = page.locator('dialog [role="region"]');
    await expect(details).toHaveAttribute('tabindex', '0');
    await details.focus();
    await expect(details).toBeFocused();
    await page.keyboard.press('End');
    await expect
      .poll(() => details.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2))
      .toBe(true);
    await accessible(page);
  });

  test('two tabs cannot replace a review and exports omit notes', async ({ page, context }) => {
    const other = await context.newPage();
    await Promise.all([page.goto(base()), other.goto(base())]);
    const firstNote = 'Check this policy with the service owner';
    const secondNote = 'ألغي الطلب قبل بدء العمل';
    await draft(page, firstNote);
    await draft(other, secondNote);
    await page.locator('button[type=submit]').click();
    await expect(page.locator('.history-item').first()).toContainText(firstNote);
    await other.locator('button[type=submit]').click();
    await expect(other.locator('#refresh-review')).toBeVisible();
    await other.locator('#refresh-review').click();
    await expect(other.locator('#note')).toHaveValue(secondNote);
    await expect(other.locator('#refresh-review')).toHaveCount(0);
    await expect(other.locator('input[name="decision"]:checked')).toHaveCount(0);
    await other.locator('[value="acknowledged"]').check();
    await other.locator('button[type=submit]').click();
    await expect(other.locator('.history-item')).toHaveCount(2);
    await other.reload();
    await other.locator('#review').click();
    await expect(other.locator('.history-item').nth(0)).toContainText(secondNote);
    await expect(other.locator('.history-item').nth(1)).toContainText(firstNote);
    await other.keyboard.press('Escape');
    const [file] = await Promise.all([
      other.waitForEvent('download'),
      other.locator('#export').click(),
    ]);
    expect(file.suggestedFilename()).toBe('sla-review-2026-06.json');
    const path = await file.path();
    const raw = await readFile(path, 'utf8');
    expect(raw).not.toContain(firstNote);
    expect(raw).not.toContain(secondNote);
    expect(
      execFileSync(process.execPath, ['scripts/verify.mjs', path], { encoding: 'utf8' }),
    ).toContain('85/92 ≈ 92.4%');
  });

  test('keyboard, contrast and labels across the two interface languages', async ({ page }) => {
    await page.goto(base());
    await expect(entries(page)).toHaveCount(100);
    await accessible(page);
    await page.locator('#language').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await accessible(page);
    await page.locator('#review').click();
    await expect(page.locator('dialog')).toBeVisible();
    await accessible(page);
  });

  if (mode === 'client') {
    test('a month change never exposes the old export, tickets or error', async ({ page }) => {
      await page.goto(base());
      await expect(entries(page)).toHaveCount(100);
      // Observe intermediate commits too. Looking only at the last render
      // misses stale content that gets removed by the following effect.
      await page.evaluate(() => {
        const root = document.querySelector('main')!;
        const observer = new MutationObserver((records) => {
          const month = document.querySelector<HTMLSelectElement>('#period')!.value;
          for (const record of records) {
            for (const item of record.addedNodes) {
              if (!(item instanceof Element)) continue;
              const includes = (selector: string) =>
                item.matches(selector) || !!item.querySelector(selector);
              const june = includes('[data-ticket^="T-2606-"]');
              const failure = includes('[role="alert"]');
              if (
                june ||
                (month === '2026-05' && includes('#export')) ||
                (month === '2026-04' && failure)
              ) {
                root.dataset.stale = month;
              }
            }
          }
        });
        observer.observe(root, { childList: true, subtree: true });
      });
      await page.route('**/graphql', (route) => route.fulfill({ status: 503 }), { times: 1 });
      await page.locator('#period').selectOption('2026-05');
      await expect(page.locator('main [role=alert]')).toBeVisible();
      await expect(entries(page)).toHaveCount(0);
      await expect(page.locator('#export')).toHaveCount(0);
      await page.locator('#period').selectOption('2026-04');
      await expect(page.locator('[data-ticket="T-2604-001"]')).toHaveCount(1);
      await expect(page.locator('main [role=alert]')).toHaveCount(0);
      expect(await page.locator('main').getAttribute('data-stale')).toBeNull();
    });

    test('failed query can be retried in place', async ({ page }) => {
      await page.route('**/graphql', (route) => route.fulfill({ status: 503 }), { times: 1 });
      await page.goto(base());
      await page.getByRole('button', { name: 'Try again' }).click();
      await expect(entries(page)).toHaveCount(100);
    });
  } else {
    test('storage loss leaves a closed draft available to copy', async ({ page }) => {
      await page.goto(base());
      await draft(page, 'Saved example');
      await page.locator('button[type=submit]').click();
      await page.locator('#add-review').click();
      await page.locator('#note').fill('Unsubmitted example');
      await page.keyboard.press('Escape');
      await page.evaluate(
        () =>
          new Promise<void>((resolve, reject) => {
            const request = indexedDB.deleteDatabase('sla-review.demo.v1');
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          }),
      );
      await expect(page.locator('.last')).toHaveCount(0);
      await page.locator('#period').selectOption('2026-05');
      await expect(page.locator('[data-ticket]')).toHaveCount(40);
      await expect(page.locator('#review')).toHaveCount(0);
      await page.locator('#period').selectOption('2026-06');
      await page.locator('#view-draft').click();
      await expect(page.locator('#note')).toHaveValue('Unsubmitted example');
      await expect(page.locator('#note')).toHaveJSProperty('readOnly', true);
      await expect(page.locator('button[type=submit]')).toHaveCount(0);
    });

    test('storage cleared with a draft open switches the panel to read only', async ({ page }) => {
      await page.goto(base());
      await draft(page, 'Recoverable review');
      await page.locator('[value="assign"]').check();
      await page.locator('#followup-team').selectOption('operations');
      await page.locator('#followup-task').selectOption('timestamps');
      await page.locator('#followup-due').fill('2026-01');
      await page.evaluate(
        () =>
          new Promise<void>((resolve, reject) => {
            const request = indexedDB.deleteDatabase('sla-review.demo.v1');
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          }),
      );
      await expect(page.locator('dialog')).toContainText('Copy your note');
      await expect(page.locator('#note')).toHaveValue('Recoverable review');
      await expect(page.locator('dialog dd')).toHaveText([
        'Operations',
        '2026-01',
        'Verify source timestamps',
      ]);
      await expect(page.locator('button[type=submit]')).toHaveCount(0);
    });

    test('a failed browser write leaves the draft available to copy without a retry loop', async ({
      page,
    }) => {
      await page.goto(base());
      const text = 'Check the cancellation rule';
      await draft(page, text);
      await page.evaluate(() => {
        IDBObjectStore.prototype.put = () => {
          throw new DOMException('Storage full', 'QuotaExceededError');
        };
      });
      await page.locator('button[type=submit]').click();
      await expect(page.locator('dialog')).toContainText('Copy your note');
      await expect(page.locator('#note')).toHaveValue(text);
      await expect(page.locator('#note')).toHaveJSProperty('readOnly', true);
      await expect(page.locator('button[type=submit]')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.locator('#review')).toHaveCount(0);
      await expect(entries(page)).toHaveCount(100);
    });

    test('an IndexedDB read failure after opening keeps the clean report available', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        IDBObjectStore.prototype.get = () => {
          throw new DOMException('Storage revoked', 'InvalidStateError');
        };
      });
      await page.goto(base());
      await expect(entries(page)).toHaveCount(100);
      await expect(page.locator('footer.wrap')).toContainText('Browser storage is unavailable');
      await expect(page.locator('#review')).toHaveCount(0);
      await page.locator('#period').selectOption('2026-05');
      await expect(entries(page)).toHaveCount(40);
      const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#export').click(),
      ]);
      expect(file.suggestedFilename()).toBe('sla-review-2026-05.json');
    });

    test('storage denied still allows inspection and download', async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'indexedDB', {
          get() {
            throw new Error('Storage disabled');
          },
        });
      });
      await page.goto(base());
      await expect(entries(page)).toHaveCount(100);
      await expect(page.locator('footer.wrap')).toContainText('Browser storage is unavailable');
      await expect(page.locator('#review')).toHaveCount(0);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#export').click(),
      ]);
      expect(download.suggestedFilename()).toBe('sla-review-2026-06.json');
    });
  }
});
