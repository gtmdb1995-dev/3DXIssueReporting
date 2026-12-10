import { test, expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * PLAN.md M5 "done when": build an "Issues & Change Actions" board in the UI only from the M4
 * example datasets (KPI tiles, state bar, overdue table, monthly trend, drill-down from a Change
 * Action to its affected items), and the board survives export → import.
 */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;
const examples = fileURLToPath(new URL('../../examples/datasets.json', import.meta.url));

function watch(page: Page) {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return { requests, errors };
}

interface VisualSpec {
  title: string;
  dataset: string;
  kind: string;
  where?: string;
  measureWhere?: string;
  measureName?: string;
  sort?: string;
  size?: string;
}

async function addVisual(page: Page, v: VisualSpec) {
  await page.getByTestId('add-classic-visual').click();
  const ed = page.getByTestId('visual-editor');
  await ed.getByTestId('visual-dataset').selectOption({ label: v.dataset });
  await ed.getByTestId('visual-kind').selectOption(v.kind);
  await ed.getByTestId('visual-title').fill(v.title);
  if (v.measureName) await ed.getByLabel('Measure name').first().fill(v.measureName);
  if (v.measureWhere) await ed.getByTestId('measure-where').first().fill(v.measureWhere);
  if (v.where) await ed.getByTestId('visual-where').fill(v.where);
  if (v.sort) await ed.getByTestId('visual-sort').selectOption(v.sort);
  if (v.size) await ed.getByTestId('visual-size').selectOption(v.size);
  await expect(ed.getByTestId('visual-problems')).toHaveCount(0);
  await ed.getByTestId('visual-done').click();
  await expect(ed).toHaveCount(0);
}

const visual = (page: Page, title: string): Locator => page.locator('article.visual', { has: page.getByRole('heading', { name: title, exact: true }) });
const kpi = async (page: Page, title: string) => Number((await visual(page, title).getByTestId('kpi-value').innerText()).replace(/\D/g, ''));

test('build the Issues & Change Actions board in the UI, use it, export, import: same board', async ({ page }) => {
  const { requests, errors } = watch(page);
  await page.goto(url);
  // The inspector and the advanced tabs are behind "Show technical details".
  await page.getByTestId('show-technical').check();

  // The example datasets from M4 (importing datasets is not building the board).
  await page.getByTestId('tab-datasets').click();
  await page.getByTestId('import-file').setInputFiles(examples);
  await expect(page.getByTestId('notice')).toContainText('Imported 7 datasets');

  // 1. A new board, with a second tab.
  await page.getByTestId('tab-boards').click();
  await page.getByTestId('new-board').click();
  await page.getByTestId('board-name').fill('Issues & Change Actions');
  await page.getByTestId('tab-name').fill('Issues');

  // 2. KPI tiles, state bar, overdue table, monthly trend.
  await addVisual(page, { title: 'Open Issues', dataset: 'Open Issues by state and priority', kind: 'kpi' });
  await addVisual(page, { title: 'Overdue Issues', dataset: 'Open Issues: days open and overdue per owner', kind: 'kpi', measureName: 'Overdue', measureWhere: 'overdue' });
  await addVisual(page, { title: 'Open Issues by state', dataset: 'Open Issues by state and priority', kind: 'stackedBar', size: 'l' });
  await addVisual(page, { title: 'Created vs. closed per month', dataset: 'Issues created vs. closed per month', kind: 'line', size: 'l' });
  await addVisual(page, { title: 'Overdue Issues list', dataset: 'Open Issues: days open and overdue per owner', kind: 'table', where: 'overdue', sort: 'dueDate' });
  await page.getByTestId('add-tab').click();
  await page.getByTestId('tab-name').fill('Change Actions');
  await addVisual(page, { title: 'Open Change Actions by state', dataset: 'Open Change Actions by state and severity', kind: 'bar', size: 'l' });

  // 3. A board filter on owner.
  await page.getByTestId('new-filter-field').selectOption({ label: 'Owner' });
  await page.getByTestId('add-filter').click();

  await expect(page.getByTestId('board-problems')).toHaveCount(0);
  await page.getByTestId('save-board').click();
  await expect(page.getByTestId('board-notice')).toContainText('Saved "Issues & Change Actions"');
  await page.getByTestId('toggle-edit').click();

  // 4. The numbers agree with each other.
  await page.getByTestId('board-tab-tab1').click();
  const open = await kpi(page, 'Open Issues');
  const overdue = await kpi(page, 'Overdue Issues');
  expect(open).toBeGreaterThan(50);
  expect(overdue).toBeGreaterThan(0);
  expect(overdue).toBeLessThan(open);
  await expect(visual(page, 'Overdue Issues list').locator('tbody tr')).toHaveCount(overdue);
  await expect(visual(page, 'Open Issues by state').getByTestId('chart').locator('canvas')).toHaveCount(1);
  await expect(visual(page, 'Created vs. closed per month').getByTestId('chart').locator('canvas')).toHaveCount(1);

  // 5. Click "Active" in the state bar (via its data list): the KPI follows, the rows show.
  const bar = visual(page, 'Open Issues by state');
  await bar.locator('summary', { hasText: 'Data' }).click();
  await bar.getByTestId('data-category').filter({ hasText: 'Active' }).click();
  await expect(page.getByTestId('cross-filter')).toContainText('Maturity State = Active');
  const active = await kpi(page, 'Open Issues');
  expect(active).toBeLessThan(open);
  await expect(page.getByTestId('drill-row')).toHaveCount(active);
  await page.getByTestId('cross-filter').getByRole('button').click();
  expect(await kpi(page, 'Open Issues')).toBe(open);

  // 6. Board filter: one owner.
  await page.getByTestId('filter-owner').locator('summary').click();
  await page.getByTestId('filter-owner').getByLabel('Demo User 01').check();
  const ownerOpen = await kpi(page, 'Open Issues');
  expect(ownerOpen).toBeLessThan(open);
  await expect(visual(page, 'Open Issues').getByText('Filtered by Owner')).toBeVisible();
  await page.getByTestId('filter-owner').getByRole('button', { name: 'Clear' }).click();
  expect(await kpi(page, 'Open Issues')).toBe(open);
  await page.getByTestId('filter-owner').locator('summary').click();

  // 7. Drill down from a Change Action to its affected items.
  await page.getByTestId('board-tab-tab2').click();
  const caBar = visual(page, 'Open Change Actions by state');
  await caBar.locator('summary', { hasText: 'Data' }).click();
  await caBar.getByTestId('data-category').filter({ hasText: 'In Work' }).click();
  await expect(page.getByTestId('drill')).toContainText('Rows behind: Open Change Actions by state · In Work');
  await page.getByTestId('drill-row').first().click();
  const relatedPanel = page.locator('.drill .related');
  await expect(relatedPanel).toContainText(/Affected/i);
  const affected = relatedPanel.locator('section', { has: page.locator('h3', { hasText: 'Affected Item' }) });
  await expect(affected.locator('li').first()).toContainText(/PRD-|DOC-/);

  // 8. Exports: CSV, XLSX and PNG of the trend. Switching tabs clears the chart selection.
  await expect(page.getByTestId('cross-filter')).toContainText('Maturity State = In Work');
  await page.getByTestId('board-tab-tab1').click();
  await expect(page.getByTestId('cross-filter')).toHaveCount(0);
  expect(await kpi(page, 'Open Issues')).toBe(open);
  const trend = visual(page, 'Created vs. closed per month');
  const [csv] = await Promise.all([page.waitForEvent('download'), trend.getByTestId('export-csv').click()]);
  expect(csv.suggestedFilename()).toBe('created-vs-closed-per-month.csv');
  expect(readFileSync(await csv.path(), 'utf8')).toMatch(/^\uFEFFCreated \(month\),Created,Closed\r\n\d{4}-\d{2},/);
  const [xlsx] = await Promise.all([page.waitForEvent('download'), trend.getByTestId('export-xlsx').click()]);
  expect(xlsx.suggestedFilename()).toBe('created-vs-closed-per-month.xlsx');
  expect(readFileSync(await xlsx.path()).subarray(0, 2).toString()).toBe('PK');
  const [png] = await Promise.all([page.waitForEvent('download'), trend.getByTestId('export-png').click()]);
  expect(png.suggestedFilename()).toBe('created-vs-closed-per-month.png');
  expect([...readFileSync(await png.path()).subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);

  // 9. Export the board, forget everything, import the file: same board, same numbers.
  const [boardFile] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-board').click()]);
  expect(boardFile.suggestedFilename()).toBe('issues-change-actions.board.json');
  const file = await boardFile.path();
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { boards: unknown[]; datasets: { id: string }[] };
  expect(saved.boards).toHaveLength(1);
  expect(saved.datasets.map((d) => d.id).sort()).toEqual(['issueAgeingPerOwner', 'issuesCreatedClosedPerMonth', 'openCasByStateSeverity', 'openIssuesByStatePriority']);

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByTestId('board-list')).toContainText('No boards yet.');
  await page.getByTestId('import-board').setInputFiles(file);
  await expect(page.getByTestId('board-notice')).toContainText('Imported 1 board and 4 new datasets');
  await expect(page.getByTestId('board-title')).toHaveText('Issues & Change Actions');
  await expect.poll(() => kpi(page, 'Open Issues')).toBe(open);
  expect(await kpi(page, 'Overdue Issues')).toBe(overdue);
  await expect(page.getByTestId('board-tab-tab2')).toHaveText('Change Actions');

  expect(requests, 'no network requests').toEqual([]);
  expect(errors, 'no console or page errors').toEqual([]);
});

test('a board file with a broken visual is refused with a clear message', async ({ page }) => {
  await page.goto(url);
  const bad = { schemaVersion: 1, kind: 'insight-widget/boards', boards: [{ schemaVersion: 1, id: 'b', name: 'B', filters: [], tabs: [{ id: 't', name: 'T', visuals: [{ id: 'v', title: 'V', kind: 'gauge', dataset: 'd', groupBy: [], measures: [], columns: [], size: 'm' }] }] }], datasets: [] };
  await page.getByTestId('import-board').setInputFiles({ name: 'bad.board.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) });
  await expect(page.getByTestId('board-notice')).toContainText('Could not import: board "B", tab "T", visual "V": "kind" must be one of');
});
