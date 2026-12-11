import { test, expect, type Locator, type Page } from '@playwright/test';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * PLAN.md M7 "done when": a report is built only by picking a visual type and clicking or
 * dragging fields (no datasets, no formulas), and its numbers match the M5 example board.
 */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;
const exampleBoard = fileURLToPath(new URL('../../examples/board-issues-and-cas.json', import.meta.url));

const visual = (page: Page, title: string): Locator => page.locator('article.visual', { has: page.getByRole('heading', { name: title, exact: true }) });
const kpi = async (page: Page, title: string) => Number((await visual(page, title).getByTestId('kpi-value').innerText()).replace(/\D/g, ''));
const cells = async (v: Locator) => {
  await v.locator('summary', { hasText: 'Data' }).click();
  const texts = await v.getByTestId('data-cell').allInnerTexts();
  return texts.map((t) => Number(t.replace(/\D/g, '')));
};
const pane = (page: Page) => page.getByTestId('report-pane');

/** Choose the Filters box, click a field (the other way besides dragging), choose the box off again. */
async function notClosed(page: Page, index: number) {
  const head = pane(page).getByTestId('well-filters').getByRole('button', { name: 'Only include' });
  await head.click();
  await pane(page).getByTestId('field-state').click();
  await head.click();
  await pane(page).getByTestId(`filter-op-${index}`).selectOption('notIn');
  await pane(page).getByTestId(`filter-value-${index}-Closed`).check();
}

test('build a report by clicking and dragging fields; numbers match the example board', async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  // The inspector and the advanced tabs are behind "Show technical details".
  await page.getByTestId('show-technical').check();
  await expect(page.getByTestId('tab-boards')).toHaveText('Reports');

  // The reference: the M5 example board, built on datasets with formulas.
  await page.getByTestId('import-board').setInputFiles(exampleBoard);
  await expect(visual(page, 'Open Issues').getByTestId('kpi-value')).toBeVisible();
  const open = await kpi(page, 'Open Issues');
  const overdue = await kpi(page, 'Overdue Issues');
  expect(overdue).toBeGreaterThan(0);

  // 1. A new report. No datasets needed.
  await page.getByTestId('new-board').click();
  await page.getByTestId('board-name').fill('Built with fields');

  // 2. KPI: count of Issue, filter Maturity State is not Closed.
  await page.getByTestId('add-visual').click();
  await page.getByTestId('question-blank').click();
  await pane(page).getByTestId('kind-kpi').click();
  await notClosed(page, 0);
  await pane(page).getByTestId('visual-title').fill('Open (fields)');
  await expect.poll(() => kpi(page, 'Open (fields)')).toBe(open);

  // 3. KPI: overdue = also Due Date before today (a click on the field, with the Filters box chosen).
  await page.getByTestId('add-visual').click();
  await page.getByTestId('question-blank').click();
  await pane(page).getByTestId('kind-kpi').click();
  await notClosed(page, 0);
  // Bring the drop box into view first: the quick-filter chips made it taller, and a scroll in
  // the middle of a drag made the drag pick up the field next to Due Date.
  await pane(page).getByTestId('well-filters').scrollIntoViewIfNeeded();
  await pane(page).getByTestId('field-dueDate').dragTo(pane(page).getByTestId('well-filters'));
  await expect(pane(page).getByTestId('filter-op-1')).toHaveValue('beforeToday');
  await pane(page).getByTestId('visual-title').fill('Overdue (fields)');
  await expect.poll(() => kpi(page, 'Overdue (fields)')).toBe(overdue);

  // 4. Stacked bar: click State (→ X-axis) and Priority (→ Stack by); the title follows.
  await page.getByTestId('add-visual').click();
  await page.getByTestId('question-blank').click();
  await pane(page).getByTestId('kind-stackedBar').click();
  await pane(page).getByTestId('field-state').click();
  await pane(page).getByTestId('field-priority').click();
  await notClosed(page, 0);
  const title = 'Count of Issue by Maturity State and Priority';
  await expect(pane(page).getByTestId('visual-title')).toHaveValue(title);
  await expect(visual(page, title).getByTestId('chart').locator('canvas')).toHaveCount(1);
  expect((await cells(visual(page, title))).reduce((a, b) => a + b, 0)).toBe(open);

  // 5. Change Actions per affected item type: a field two objects away, found by search.
  await page.getByTestId('add-visual').click();
  await page.getByTestId('question-blank').click();
  await pane(page).getByTestId('report-root').selectOption({ label: 'Change Action' });
  await pane(page).getByTestId('field-search').fill('item type');
  await pane(page).getByTestId('field-affectedItem_itemType').dragTo(pane(page).getByTestId('well-axis'));
  const caTitle = 'Count of Change Action by Item › Item Type';
  await expect(pane(page).getByTestId('visual-title')).toHaveValue(caTitle);
  const perType = await cells(visual(page, caTitle));
  expect(perType.length).toBeGreaterThan(1);

  // 6. A table: Issue name, state and the Change Action that resolves it.
  await page.getByTestId('add-visual').click();
  await page.getByTestId('question-blank').click();
  await pane(page).getByTestId('report-root').selectOption({ label: 'Issue' });
  await pane(page).getByTestId('kind-table').click();
  await pane(page).getByTestId('field-name').click();
  await pane(page).getByTestId('field-state').click();
  await pane(page).getByTestId('field-search').fill('change action name');
  await pane(page).locator('[data-testid="field-resolvedBy_name"]').click();
  await pane(page).getByTestId('visual-title').fill('Issues and their Change Action');
  await expect(visual(page, 'Issues and their Change Action').locator('thead th')).toHaveText(['Name', 'Maturity State', 'Change Action › Name']);
  await pane(page).getByTestId('pane-done').click();
  await expect(pane(page)).toHaveCount(0);

  // 7. Save, use it: a click on a bar lists each Change Action once.
  await page.getByTestId('save-board').click();
  await expect(page.getByTestId('board-notice')).toContainText('Saved "Built with fields"');
  await page.getByTestId('toggle-edit').click();
  const ca = visual(page, caTitle);
  const first = ca.getByTestId('data-category').first();
  await first.click();
  await expect(page.getByTestId('drill-row')).toHaveCount(perType[0] as number);

  // 8. It is kept: reload, open, same numbers.
  await page.reload();
  await page.getByTestId('board-list').getByRole('button', { name: /Built with fields/ }).click();
  await expect.poll(() => kpi(page, 'Open (fields)')).toBe(open);
  expect(await kpi(page, 'Overdue (fields)')).toBe(overdue);

  await expect(page.getByTestId('inspector')).toContainText('0 rejected');
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

/** The six standard reports (config/reports/std-*.json): board id, title and tab ids. */
const STANDARD: readonly [string, string, readonly string[]][] = [
  ['stdCcb', 'Change Control Board', ['decide', 'impact']],
  ['stdProject', 'Project Management', ['overview', 'risks']],
  ['stdTeamleaders', 'Teamleaders', ['workload', 'followUp']],
  ['stdEngineers', 'Engineers', ['myWork', 'items']],
  ['stdBurndown', 'Burn down per context', ['all', 'dsk', 'dsr', 'msr']],
  ['stdMilestones', 'Milestone reviews', ['overview', 'pdr', 'cdr']],
];

test('the six standard reports open with every visual working, on every tab', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await expect(page.getByTestId('load-demo')).toHaveCount(0);
  for (const [id, title, tabs] of STANDARD) {
    await page.getByTestId(`team-${id}`).click();
    await expect(page.getByTestId('board-title')).toHaveText(title);
    for (const tab of tabs) {
      await page.getByTestId(`board-tab-${tab}`).click();
      const grid = page.getByTestId('board-grid');
      await expect(grid.locator('article.visual').first()).toBeVisible();
      await expect(grid.getByText('Loading…')).toHaveCount(0);
      await expect(grid.getByRole('alert')).toHaveCount(0);
      await expect(grid.getByTestId('visual-hint')).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
});

test('a burn down line per context; a click lists what is still open', async ({ page }) => {
  await page.goto(url);
  await page.getByTestId('team-stdBurndown').click();
  await page.getByTestId('board-tab-dsk').click();
  const burn = visual(page, 'Open Issues per DSKSystem');
  await burn.locator('summary', { hasText: 'Data' }).click();
  // One line per DSKSystem context.
  await expect(burn.getByRole('columnheader')).toHaveText(['Week', 'DSK-001', 'DSK-002', 'DSK-003']);
  const cell = burn.getByTestId('data-cell').last();
  const n = Number((await cell.innerText()).replace(/D/g, ''));
  await cell.click();
  await expect(page.getByTestId('drill-row')).toHaveCount(n);
});

test('a newcomer gets a finished visual from a question and narrows it with one click', async ({ page }) => {
  await page.goto(url);
  // Everyday view: only the reports, no inspector, no advanced tabs.
  await expect(page.getByTestId('inspector')).toHaveCount(0);
  await expect(page.getByTestId('tab-datasets')).toHaveCount(0);

  await page.getByTestId('new-board').click();
  await page.getByTestId('add-visual').click();
  await page.getByTestId('question-openIssues').click();
  const open = await kpi(page, 'How many Issues are open?');
  expect(open).toBeGreaterThan(0);

  // Change it in plain words: "Only overdue" narrows it, and switching it off brings the number back.
  await visual(page, 'How many Issues are open?').getByTestId('edit-visual').click();
  await expect(pane(page).getByTestId('chip-open')).toHaveAttribute('aria-pressed', 'true');
  await pane(page).getByTestId('chip-overdue').click();
  const overdue = await kpi(page, 'How many Issues are open?');
  expect(overdue).toBeGreaterThan(0);
  expect(overdue).toBeLessThan(open);
  await pane(page).getByTestId('chip-overdue').click();
  expect(await kpi(page, 'How many Issues are open?')).toBe(open);
});
