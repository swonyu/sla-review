import { expect, test, type Page } from '@playwright/test';
import type { Report } from '../../src/shared/contract.js';
import { eachBuild } from './builds.js';

const note = '  Check the cancellations\nراجع التذاكر الملغاة  ';
const assignment = { team: 'reporting', task: 'exclusions', dueOn: '2026-07-10' };
const receipt = {
  revision: 1,
  decision: 'flagged',
  note: note.trim(),
  createdAt: '2026-07-01T08:00:00.000Z',
};

async function assign(page: Page) {
  await page.locator('[value="assign"]').check();
  await page.getByLabel('Responsible team').selectOption(assignment.team);
  await page.getByLabel('Task', { exact: true }).selectOption(assignment.task);
  await page.getByLabel('Due date').fill(assignment.dueOn);
}

async function expectUnconfirmed(page: Page) {
  await expect(page.getByRole('alert')).toContainText('Couldn’t confirm the save');
  await expect(page.getByText('Review saved', { exact: true })).toHaveCount(0);
  await expect(page.locator('#note')).toHaveValue(note);
  await expect(page.locator('button[type=submit]')).toBeDisabled();
}

async function expectIncompleteReport(page: Page, base: string, change: (report: Report) => void) {
  await page.route(
    base + '/graphql',
    async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      change(json.data.report);
      await route.fulfill({ response, json });
    },
    { times: 1 },
  );
  const refresh = page.locator('#refresh-review');
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await expect(page.getByRole('alert')).toContainText('Your draft is still here');
  await expect(page.locator('button[type=submit]')).toBeDisabled();
  await expect(page.locator('#note')).toHaveValue(note);
}

eachBuild((mode, base) => {
  if (mode !== 'client') return;

  test('a successful HTTP response must confirm the submitted review', async ({ page }) => {
    await page.goto(base());
    await page.locator('#review').click();
    await page.locator('#note').fill(note);
    for (const [reason, status, json] of [
      ['accepted but pending', 202, receipt],
      ['empty receipt', 201, {}],
      ['contradictory month', 201, { ...receipt, period: '2026-05' }],
      ['contradictory error', 201, { ...receipt, error: 'Write failed' }],
      ['wrong revision', 201, { ...receipt, revision: 2 }],
      ['different note', 201, { ...receipt, note: 'Review another month' }],
      ['different decision', 201, { ...receipt, decision: 'acknowledged' }],
      ['impossible date', 201, { ...receipt, createdAt: '2026-02-29T08:00:00.000Z' }],
      ['null instead of omitted assignment', 201, { ...receipt, followUp: null }],
      ['unexpected assignment', 201, { ...receipt, followUp: assignment }],
    ] as const) {
      await test.step(reason, async () => {
        await page.route(base() + '/api/reviews', (route) => route.fulfill({ status, json }), {
          times: 1,
        });
        await page.locator('[value="flagged"]').check();
        await page.getByRole('button', { name: 'Save review' }).click();
        await expectUnconfirmed(page);
        await expect(page.locator('.history-item')).toHaveCount(0);
        await page.locator('#refresh-review').click();
        await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
        await expect(page.locator('#note')).toHaveValue(note);
      });
    }

    await assign(page);
    await page.route(
      base() + '/api/reviews',
      (route) => route.fulfill({ status: 201, json: receipt }),
      { times: 1 },
    );
    await page.getByRole('button', { name: 'Save assignment' }).click();
    await expectUnconfirmed(page);

    // The same review without the assignment should save against the real API.
    await page.locator('#refresh-review').click();
    await page.locator('[value="flagged"]').check();
    await page.getByRole('button', { name: 'Save review' }).click();
    await expect(page.getByText('Review saved', { exact: true })).toBeVisible();
    await expect(page.locator('.history-item p')).toHaveText(note.trim());
  });

  test('the oldest visible completion can reference an assignment outside the last 20 reviews', async ({
    page,
  }) => {
    for (let expectedRevision = 0; expectedRevision < 21; expectedRevision++) {
      const response = await page.request.post(base() + '/api/reviews', {
        data: {
          period: '2026-05',
          expectedRevision,
          decision: expectedRevision === 1 ? 'acknowledged' : 'flagged',
          note: 'Review the May exclusions',
          followUp:
            expectedRevision === 0 ? assignment : expectedRevision === 1 ? 'complete' : undefined,
        },
      });
      expect(response.status()).toBe(201);
    }
    await page.goto(base());
    await page.locator('#period').selectOption('2026-05');
    await page.locator('#review').click();
    const history = page.locator('.history-item');
    await expect(history).toHaveCount(20);
    await expect(history.first()).toContainText('Revision 21');
    await expect(history.last()).toContainText('Follow-up completed');
    await expect(history.last().locator('.followup-details time')).toHaveText(assignment.dueOn);
  });
});

// Start with a fresh database. The recovery cases write to June and May respectively.
eachBuild((mode, base) => {
  if (mode !== 'client') return;

  test('a lost reply after commit lets the reviewer check history without resubmitting', async ({
    page,
  }) => {
    await page.goto(base());
    await page.locator('#review').click();
    await assign(page);
    await page.locator('#note').fill(note);
    let writes = 0;
    await page.route(base() + '/api/reviews', async (route) => {
      writes++;
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.abort();
    });
    const save = page.getByRole('button', { name: 'Save assignment' });
    await save.click();
    await expectUnconfirmed(page);
    await page.keyboard.press('Escape');
    await page.locator('#review').click();
    await expectUnconfirmed(page);
    await page.route(base() + '/graphql', (route) => route.abort(), { times: 1 });
    const refresh = page.locator('#refresh-review');
    await refresh.click();
    await expect(page.getByRole('alert')).toContainText('Your draft is still here');
    await expect(save).toBeDisabled();
    await expect(page.locator('#note')).toHaveValue(note);
    await expect(page.getByLabel('Responsible team')).toHaveValue(assignment.team);
    await expect(page.getByLabel('Task', { exact: true })).toHaveValue(assignment.task);
    await expect(page.getByLabel('Due date')).toHaveValue(assignment.dueOn);

    const assigned = { ...receipt, followUp: assignment };
    for (const [reason, change] of [
      ['missing history', { reviews: undefined }],
      ['null history', { reviews: null }],
      ['empty history', { reviews: [] }],
      ['wrong revision', { reviews: [{ ...assigned, revision: 2 }] }],
      ['missing assignment field', { reviews: [receipt] }],
      ['partial assignment', { reviews: [{ ...receipt, followUp: { team: assignment.team } }] }],
      ['missing tickets', { tickets: undefined }],
    ] as const) {
      await test.step(reason, () =>
        expectIncompleteReport(page, base(), (report) => Object.assign(report, change)),
      );
    }
    await expectIncompleteReport(page, base(), ({ tickets }) =>
      Object.assign(tickets[0], { id: null }),
    );
    await expectIncompleteReport(page, base(), ({ summary }) =>
      Object.assign(summary, { adjustedPct: '92.4' }),
    );
    await expect(page.locator('.history-item')).toHaveCount(0);

    await refresh.click();
    await expect(page.locator('.history-item p')).toHaveText(note.trim());
    await expect(page.locator('#note')).toHaveValue(note);
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Save review' }).click();
    await expect(page.getByRole('alert')).toContainText('Choose a decision');
    expect(writes).toBe(1);
  });

  test('completion must match the open assignment', async ({ page }) => {
    const url = base() + '/api/reviews';
    const setup = await page.request.post(url, {
      data: {
        period: '2026-05',
        expectedRevision: 0,
        decision: 'flagged',
        note: 'Check the May exclusions',
        followUp: assignment,
      },
    });
    expect(setup.status()).toBe(201);
    await page.goto(base());
    await page.locator('#period').selectOption('2026-05');
    await page.locator('#review').click();
    await page.locator('#add-review').click();
    await page.locator('[value="complete"]').check();
    await page.getByRole('textbox', { name: 'Outcome' }).fill(note);
    await page.route(url, async (route) => {
      expect(route.request().postDataJSON()).toEqual({
        period: '2026-05',
        expectedRevision: 1,
        decision: 'acknowledged',
        note: note.trim(),
        followUp: 'complete',
      });
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      const json = await response.json();
      json.followUp.dueOn = '2026-07-09';
      await route.fulfill({ response, json });
    });
    await page.getByRole('button', { name: 'Complete follow-up' }).click();
    await expectUnconfirmed(page);
    await expectIncompleteReport(page, base(), ({ reviews }) => {
      reviews[0].followUp = null;
    });
    await expect(page.locator('.history-item')).toContainText('Open follow-up');
    await page.locator('#refresh-review').click();
    await expect(page.locator('.history-item')).toContainText('Follow-up completed');
    await expect(page.locator('.followup-details time')).toHaveText(assignment.dueOn);
  });
});

eachBuild((mode, base) => {
  if (mode !== 'client') return;

  test('an older report cannot hide the open assignment after a lost completion reply', async ({
    page,
  }) => {
    const query = base() + '/graphql';
    const [initial] = await Promise.all([page.waitForResponse(query), page.goto(base())]);
    const original = await initial.json();
    expect(original.data.report.summary.revision).toBe(0);
    await page.locator('#review').click();
    await assign(page);
    await page.locator('#note').fill('Check the June exclusions');
    await page.getByRole('button', { name: 'Save assignment' }).click();
    await page.locator('#add-review').click();
    await page.locator('[value="complete"]').check();
    await page.getByRole('textbox', { name: 'Outcome' }).fill(note);
    let writes = 0;
    await page.route(base() + '/api/reviews', async (route) => {
      writes++;
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      await route.abort();
    });
    await page.getByRole('button', { name: 'Complete follow-up' }).click();
    await expectUnconfirmed(page);

    await page.route(query, (route) => route.fulfill({ json: original }), { times: 1 });
    const refresh = page.locator('#refresh-review');
    await refresh.click();
    await expect(page.getByRole('alert')).toContainText('Your draft is still here');
    const latest = page.locator('.history-item');
    await expect(latest).toContainText('Open follow-up');
    await expect(latest).toContainText('Revision 1');
    await expect(page.locator('#note')).toHaveValue(note);
    await expect(page.locator('button[type=submit]')).toBeDisabled();
    await refresh.click();
    await expect(latest).toContainText('Follow-up completed');
    await expect(latest).toContainText('Revision 2');
    await expect(page.locator('#note')).toHaveValue(note);
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    expect(writes).toBe(1);
  });
});
