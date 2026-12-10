import { test, expect, type Locator, type Page } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * PLAN.md M8: team reports (read-only, copy), checks on import, drill-through, Top N with Other,
 * KPI targets, table highlights and single-visual mode.
 */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;
const visual = (page: Page, title: string): Locator => page.locator('article.visual', { has: page.getByRole('heading', { name: title, exact: true }) });
const grid = (page: Page) => page.getByTestId('board-grid');
async function settled(page: Page) {
  await expect(grid(page).getByText('Loading…')).toHaveCount(0);
  await expect(grid(page).getByRole('alert')).toHaveCount(0);
}
async function openIssueHealth(page: Page) {
  await page.goto(url);
  // The inspector and the advanced tabs are behind "Show technical details".
  await page.getByTestId('show-technical').check();
  await page.getByTestId('team-issueHealth').click();
  await expect(page.getByTestId('board-title')).toHaveText('Issue health');
  await settled(page);
}

test('team reports open read-only, show targets and highlights, and can be copied', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openIssueHealth(page);
  await expect(page.getByTestId('team-badge')).toHaveText('Team report · read-only');
  await expect(page.getByTestId('toggle-edit')).toHaveCount(0);
  await expect(page.getByTestId('save-board')).toHaveCount(0);
  await expect(page.getByTestId('team-reports')).not.toContainText('problem');

  // KPI targets: an icon and a word, not colour alone
  await expect(visual(page, 'Overdue Issues').getByTestId('kpi-status')).toHaveText(/^(✓ On target|⚠ Warning|⛔ Critical)$/);
  await expect(visual(page, 'Open Issues').getByTestId('kpi-status')).toBeVisible();

  // Highlights on the details tab
  await page.getByTestId('board-tab-details').click();
  await settled(page);
  await expect(visual(page, 'Open Issues').getByTestId('cell-level').first()).toBeVisible();

  // Drafts are hidden until asked for
  await expect(page.getByTestId('team-caWorkload')).toHaveCount(0);
  await page.getByTestId('show-drafts').check();
  await expect(page.getByTestId('team-caWorkload')).toContainText('Draft');

  // Copy: it becomes one of my reports, which I can change
  await page.getByTestId('copy-report').click();
  await expect(page.getByTestId('board-list')).toContainText('Issue health');
  await expect(page.getByTestId('toggle-edit')).toBeVisible();
  await expect(page.getByTestId('team-badge')).toHaveCount(0);
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');
  expect(errors).toEqual([]);
});

test('Top N shows Other; a click drills through to the details tab with exactly those Issues', async ({ page }) => {
  await openIssueHealth(page);
  const bar = visual(page, 'Open Issues per owner (top 6)');
  await expect(bar.getByTestId('drill-note')).toContainText('Details');
  await bar.locator('summary', { hasText: 'Data' }).click();
  await expect(bar.getByTestId('data-category')).toHaveCount(7);
  await expect(bar.getByTestId('data-category').last()).toHaveText('(other)');
  const other = Number((await bar.getByTestId('data-cell').last().innerText()).replace(/\D/g, ''));
  expect(other).toBeGreaterThan(0);

  await bar.getByTestId('data-category').last().click();
  await expect(page.getByTestId('board-tab-details')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('drill-through')).toContainText(`(${other})`);
  await settled(page);
  await expect(visual(page, 'Open Issues').getByTestId('visual-table').locator('tbody tr')).toHaveCount(other);

  await page.getByTestId('drill-back').click();
  await expect(page.getByTestId('board-tab-overview')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('drill-through')).toHaveCount(0);
});

/** Opens "More options" in the report editor (closed by default), if it is not open yet. */
async function moreOptions(page: Page) {
  const format = page.getByTestId('format');
  if ((await format.getAttribute('open')) === null) await format.locator('summary').click();
}

test('format settings in the report editor: target and Top N', async ({ page }) => {
  await openIssueHealth(page);
  await page.getByTestId('copy-report').click();
  await page.getByTestId('toggle-edit').click();
  await visual(page, 'Open Issues').getByTestId('edit-visual').click();
  await moreOptions(page);
  await page.getByTestId('target-better').selectOption('lower');
  await page.getByTestId('target-warning').fill('');
  await page.getByTestId('target-warning').press('Tab');
  await page.getByTestId('target-critical').fill('1');
  await page.getByTestId('target-critical').press('Tab');
  await expect(visual(page, 'Open Issues').getByTestId('kpi-status')).toHaveText('⛔ Critical');

  await visual(page, 'Open Issues per owner (top 6)').getByTestId('edit-visual').click();
  await moreOptions(page);
  await page.getByTestId('format-top').fill('2');
  await page.getByTestId('format-top').press('Tab');
  await page.getByTestId('pane-done').click();
  await page.getByTestId('toggle-edit').click();
  const bar = visual(page, 'Open Issues per owner (top 6)');
  await bar.locator('summary', { hasText: 'Data' }).click();
  await expect(bar.getByTestId('data-category')).toHaveCount(3);
});

test('importing a file with mistakes lists them, with suggestions', async ({ page }) => {
  await page.goto(url);
  const board = {
    schemaVersion: 1,
    id: 'typo',
    name: 'Typo',
    filters: [],
    tabs: [
      {
        id: 't1',
        name: 'One',
        visuals: [
          {
            id: 'v1',
            title: 'By state',
            kind: 'bar',
            dataset: '',
            groupBy: [],
            measures: [],
            columns: [],
            size: 'l',
            report: { concept: 'Issue', axis: [{ field: 'stat' }], values: [{ id: 'm1', op: 'count' }], filters: [{ field: 'priority', op: 'in', values: ['Hgh'] }], columns: [] },
          },
        ],
      },
    ],
  };
  const file = JSON.stringify({ schemaVersion: 1, kind: 'insight-widget/boards', boards: [board], datasets: [] });
  await page.getByTestId('import-board').setInputFiles({ name: 'typo.board.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  await expect(page.getByTestId('board-notice')).toContainText('Check found 2 problems');
  const problems = page.getByTestId('import-problems');
  await expect(problems).toContainText('unknown field "stat" (did you mean "state"?)');
  await expect(problems).toContainText('the value "Hgh" does not exist (did you mean "High"?)');
});

test('pin one visual: the widget shows only that visual, also after a reload', async ({ page }) => {
  await openIssueHealth(page);
  await page.getByTestId('copy-report').click();
  await settled(page);
  await visual(page, 'Overdue Issues').getByTestId('pin-visual').click();
  await expect(page.getByTestId('tab-boards')).toHaveCount(0);
  await expect(grid(page).locator('article.visual')).toHaveCount(1);
  await expect(grid(page).getByRole('heading', { name: 'Overdue Issues' })).toBeVisible();

  await page.reload();
  await expect(grid(page).locator('article.visual')).toHaveCount(1);
  await settled(page);
  await expect(visual(page, 'Overdue Issues').getByTestId('kpi-value')).toBeVisible();

  await page.getByTestId('unpin').click();
  await expect(page.getByTestId('tab-boards')).toBeVisible();
  await expect(grid(page).locator('article.visual')).toHaveCount(5);
});
