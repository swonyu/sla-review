import { test, expect } from '@playwright/test';
import { eachBuild, accessible } from './builds.js';

eachBuild((_mode, base) => {
  test.use({ viewport: { width: 320, height: 720 }, colorScheme: 'light' });

  test('the report and verifier use both local fonts and fit enlarged text', async ({ page }) => {
    for (const path of ['/', '/verify.html']) {
      await page.goto(base() + path);
      const heading = page.locator('main h1 em');
      const root = page.locator('html');
      await expect(heading).toBeVisible();
      for (const language of ['en', 'ar']) {
        if ((await root.getAttribute('lang')) !== language) await page.locator('#language').click();
        await expect(root).toHaveAttribute('lang', language);
        await expect(heading).toHaveCSS('font-style', 'normal');
        await expect(heading).toHaveCSS('font-weight', '700');
        await expect(heading).toHaveCSS(
          'font-family',
          /Space Grotesk Variable.*Alexandria Variable/,
        );
        const loaded = await page.evaluate(async () => {
          await document.fonts.ready;
          return [...document.fonts]
            .filter((face) => face.status === 'loaded')
            .map((face) => face.family.replace(/["']/g, ''))
            .sort();
        });
        expect(loaded).toEqual(['Alexandria Variable', 'Space Grotesk Variable']);
        if (path === '/') {
          await expect(page.locator('.score')).toHaveCSS('font-variant-numeric', 'tabular-nums');
          const menu = page.locator('.menu-trigger');
          const brand = page.locator('.masthead .brand');
          await expect(menu).toBeVisible();
          const button = (await menu.boundingBox())!;
          const logo = (await brand.boundingBox())!;
          expect(button.y).toBeLessThan(logo.y + logo.height);
          expect(button.y + button.height).toBeGreaterThan(logo.y);
        }
        const width = await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
          const width = document.documentElement.scrollWidth;
          document.documentElement.style.fontSize = '';
          return width;
        });
        expect(width).toBe(320);
      }
    }
  });

  test('the decision comes first and the outcome keys lead to the right records', async ({
    page,
  }) => {
    await page.goto(base());
    const root = page.locator('html');
    const score = page.locator('.score');
    await expect(root).toHaveCSS('color-scheme', 'dark');
    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-content')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#period')).toBeFocused();

    for (const language of ['en', 'ar']) {
      if (language === 'ar') await page.locator('#language').click();
      await expect(root).toHaveAttribute('lang', language);
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo(0, 0);
      });
      await expect(score).toHaveText('92.4%');
      await expect(score).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.exclusions')).toBeInViewport({ ratio: 1 });
      await page.locator('#search').fill('unknown');
      await page.locator('.matrix-section .legend button:has(.late)').press('Enter');
      await expect(page.locator('#late-filter')).toBeFocused();
      await expect(page.locator('#search')).toHaveValue('');
      await expect(page.locator('#ticket-log tbody tr.late')).toHaveCount(7);
      await expect(score).toHaveText('92.4%');
      await page.locator('.exclusions').click();
      await expect(page.locator('#cancelled-filter')).toBeFocused();
      await expect(page.locator('tbody tr.cancelled')).toHaveCount(8);
      await page.locator('.ticket-link').first().press('Enter');
      await expect(page.getByRole('dialog').locator('.reason')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('.ticket-link').first()).toBeFocused();
      await page.locator('#all-filter').click();
    }
  });

  test('light mode follows the reader into the verifier and back', async ({ page }) => {
    await page.goto(base());
    const theme = page.locator('#theme');
    const root = page.locator('html');
    await expect(theme).toHaveAccessibleName('Use light mode');
    await theme.press('Enter');
    await expect(root).toHaveCSS('color-scheme', 'light');
    await expect(theme).toHaveAccessibleName('Use dark mode');
    await page.locator('[data-ticket="T-2606-002"]').click();
    await accessible(page);
    await page.keyboard.press('Escape');
    await page.goto(base() + '/verify.html#source');
    await expect(root).toHaveCSS('color-scheme', 'light');
    await page.locator('#language').click();
    await theme.click();
    await expect(root).toHaveCSS('color-scheme', 'dark');
    await page.locator('.proof-link').click();
    await expect(root).toHaveAttribute('dir', 'rtl');
    await expect(root).toHaveCSS('color-scheme', 'dark');
    await expect(page.locator('.score')).toHaveText('92.4%');
  });

  test('blocked preferences still allow local theme changes', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Disabled', 'SecurityError');
        },
      });
    });
    await page.goto(base());
    await expect(page.locator('.score')).toHaveText('92.4%');
    await page.locator('#theme').click();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  });
});
