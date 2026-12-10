import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;
const examples = fileURLToPath(new URL('../../examples/datasets.json', import.meta.url));

async function previewRows(page: Page): Promise<string[][]> {
  return page.locator('[data-testid="preview"] tbody tr').evaluateAll((trs) =>
    trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => (td.textContent ?? '').trim())),
  );
}

test('build "overdue per owner" in the UI only, export it, reload, import it, same result', async ({ page }) => {
  await page.goto(url);
  // The inspector and the advanced tabs are behind "Show technical details".
  await page.getByTestId('show-technical').check();
  await page.getByTestId('tab-datasets').click();
  await expect(page.getByTestId('ds-concept')).toContainText('Issue');
  await page.getByTestId('dataset-name').fill('Overdue per owner');

  // 1. Source: Issues whose Maturity State is not Closed
  await page.getByTestId('add-condition').click();
  const cond = page.getByTestId('condition').first();
  await cond.getByLabel('Field').selectOption('state');
  await cond.getByLabel('Operator').selectOption('neq');
  await cond.getByLabel('Value').selectOption('Closed');

  // 3. Calculated field "Overdue" = dueDate < today()
  await page.locator('summary', { hasText: 'Calculated fields' }).click();
  await page.getByTestId('add-calculated').click();
  const calc = page.getByTestId('calculated-field').first();
  await calc.getByLabel('Calculated field name').fill('Overdue');
  await calc.getByLabel('Calculated field name').blur();
  await calc.getByTestId('formula').fill('dueDate < today()');

  // 5. Summary: group by owner; values Count, and Count where overdue
  await page.getByTestId('mode-summary').check();
  await page.getByTestId('add-group').click();
  await page.getByTestId('group-by').first().getByLabel('Group by field').selectOption('owner');
  await page.getByTestId('add-measure').click();
  const m2 = page.getByTestId('measure').nth(1);
  await m2.getByLabel('Measure name').fill('Overdue');
  await m2.getByTestId('measure-where').fill('overdue');

  await expect(page.getByTestId('problems')).toHaveCount(0);
  await page.getByTestId('run-preview').click();
  await expect(page.getByTestId('preview')).toContainText('Demo User 01');
  const before = await previewRows(page);
  expect(before).toHaveLength(12);
  for (const [, count, overdue] of before) expect(Number(overdue)).toBeLessThanOrEqual(Number(count));
  const headers = await page.locator('[data-testid="preview"] thead th').allTextContents();
  expect(headers.map((h) => h.trim())).toEqual(['Owner', 'Count', 'Overdue']);

  // Save and export
  await page.getByTestId('save').click();
  await expect(page.getByTestId('saved-list')).toContainText('Overdue per owner');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export').click()]);
  const file = await download.path();
  expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ schemaVersion: 1, kind: 'insight-widget/datasets' });

  // Fresh page with empty storage, import the file, same numbers
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByTestId('show-technical').check();
  await page.getByTestId('tab-datasets').click();
  await page.getByTestId('import-file').setInputFiles(file);
  await expect(page.getByTestId('notice')).toContainText('Imported 1 dataset');
  await expect(page.getByTestId('dataset-name')).toHaveValue('Overdue per owner');
  await page.getByTestId('run-preview').click();
  await expect(page.getByTestId('preview')).toContainText('Demo User 01');
  expect(await previewRows(page)).toEqual(before);

  // Nothing was ever rejected by the gate
  await expect(page.getByTestId('inspector')).toContainText('0 rejected');
});

test('import the example datasets and run "Issues created vs. closed per month"', async ({ page }) => {
  await page.goto(url);
  // The inspector and the advanced tabs are behind "Show technical details".
  await page.getByTestId('show-technical').check();
  await page.getByTestId('tab-datasets').click();
  await page.getByTestId('import-file').setInputFiles(examples);
  await expect(page.getByTestId('notice')).toContainText('Imported 7 datasets');
  await page.getByTestId('saved-list').getByText('Issues created vs. closed per month').click();
  await page.getByTestId('run-preview').click();
  const rows = await previewRows(page);
  expect(rows.length).toBeGreaterThanOrEqual(12);
  expect(rows.every(([month]) => /^\d{4}-\d{2}$/.test(month ?? ''))).toBe(true);
  const created = rows.reduce((s, r) => s + Number(r[1]), 0);
  expect(created).toBe(300);
});

test('a bad file is refused with a clear message', async ({ page }) => {
  await page.goto(url);
  // The inspector and the advanced tabs are behind "Show technical details".
  await page.getByTestId('show-technical').check();
  await page.getByTestId('tab-datasets').click();
  await page.getByTestId('import-file').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.getByTestId('notice')).toContainText('not an Insight Widget datasets file');
});
