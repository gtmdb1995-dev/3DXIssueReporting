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
  const head = pane(page).getByTestId('well-filters').getByRole('button', { name: 'Filters on this visual' });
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
  await pane(page).getByTestId('kind-kpi').click();
  await notClosed(page, 0);
  await pane(page).getByTestId('visual-title').fill('Open (fields)');
  await expect.poll(() => kpi(page, 'Open (fields)')).toBe(open);

  // 3. KPI: overdue = also Due Date before today (a click on the field, with the Filters box chosen).
  await page.getByTestId('add-visual').click();
  await pane(page).getByTestId('kind-kpi').click();
  await notClosed(page, 0);
  await pane(page).getByTestId('field-dueDate').dragTo(pane(page).getByTestId('well-filters'));
  await expect(pane(page).getByTestId('filter-op-1')).toHaveValue('beforeToday');
  await pane(page).getByTestId('visual-title').fill('Overdue (fields)');
  await expect.poll(() => kpi(page, 'Overdue (fields)')).toBe(overdue);

  // 4. Stacked bar: click State (→ X-axis) and Priority (→ Stack by); the title follows.
  await page.getByTestId('add-visual').click();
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
  await pane(page).getByTestId('report-root').selectOption({ label: 'Change Action' });
  await pane(page).getByTestId('field-search').fill('item type');
  await pane(page).getByTestId('field-affectedItem_itemType').dragTo(pane(page).getByTestId('well-axis'));
  const caTitle = 'Count of Change Action by Item › Item Type';
  await expect(pane(page).getByTestId('visual-title')).toHaveValue(caTitle);
  const perType = await cells(visual(page, caTitle));
  expect(perType.length).toBeGreaterThan(1);

  // 6. A table: Issue name, state and the Change Action that resolves it.
  await page.getByTestId('add-visual').click();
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

test('the demo report opens with every visual working, on every tab', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('load-demo').click();
  await expect(page.getByTestId('board-title')).toHaveText('Demo: Issues & Change Actions');
  for (const [tab, count] of [['tab1', 7], ['tab2', 3], ['tab3', 3]] as const) {
    await page.getByTestId(`board-tab-${tab}`).click();
    const grid = page.getByTestId('board-grid');
    await expect(grid.locator('article.visual')).toHaveCount(count);
    await expect(grid.getByText('Loading…')).toHaveCount(0);
    await expect(grid.getByRole('alert')).toHaveCount(0);
    await expect(grid.getByTestId('visual-hint')).toHaveCount(0);
  }
  // How it is built: Edit, then Build on a visual shows its wells.
  await page.getByTestId('board-tab-tab1').click();
  await page.getByTestId('toggle-edit').click();
  await visual(page, 'Open Issues by state and priority').getByTestId('edit-visual').click();
  await expect(pane(page).getByTestId('well-axis')).toContainText('Maturity State');
  await expect(pane(page).getByTestId('well-legend')).toContainText('Priority');
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');
  expect(errors).toEqual([]);
});
