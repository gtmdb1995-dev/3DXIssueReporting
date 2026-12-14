import { test, expect, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** PowerPoint export of a whole board (every tab, board filters, chart pictures). */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;

/** Clicks PowerPoint; returns the file name and the deck's slide XML (stored ZIP, so readable as text). */
async function downloadDeck(page: Page): Promise<{ name: string; text: string; slides: number; titles: string[] }> {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-pptx').click()]);
  const path = await download.path();
  const text = readFileSync(path).toString('utf8');
  const out = fileURLToPath(new URL('../../test-results/pptx/', import.meta.url)); // git-ignored, for a manual look
  mkdirSync(out, { recursive: true });
  copyFileSync(path, `${out}${download.suggestedFilename()}`);
  const slides = new Set(text.match(/ppt\/slides\/slide\d+\.xml/g) ?? []).size;
  // Slide titles are the 24 pt bold runs.
  const titles = [...text.matchAll(/sz="2400" b="1"[^>]*>.*?<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1] ?? '');
  return { name: download.suggestedFilename(), text, slides, titles };
}

test('the Change Control Board team report downloads as a PowerPoint deck', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('team-stdCcb').click();
  await expect(page.getByTestId('board-title')).toHaveText('Change Control Board');
  const button = page.getByTestId('export-pptx');
  await expect(button).toBeEnabled();

  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(/^change-control-board-\d{4}-\d{2}-\d{2}\.pptx$/);
  const path = await download.path();
  const bytes = readFileSync(path);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  const names = bytes.toString('latin1');
  expect(names).toContain('ppt/slides/slide1.xml');
  expect(names).toContain('ppt/media/image1.png'); // charts are pictures in a real browser
  expect(errors).toEqual([]);

  // Keep a copy for a manual look (git-ignored test output).
  const out = fileURLToPath(new URL('../../test-results/pptx/', import.meta.url));
  mkdirSync(out, { recursive: true });
  copyFileSync(path, `${out}${download.suggestedFilename()}`);
});

test('the Escalations team report gives one slide per escalated, overdue Issue', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('team-stdEscalations').click();
  await expect(page.getByTestId('board-title')).toHaveText('Escalations');
  const table = page.locator('article.visual', { has: page.getByRole('heading', { name: 'Escalated and overdue Issues', exact: true }) });
  await expect(table.locator('tbody tr').first()).toBeVisible();
  const rows = await table.locator('tbody tr').count();
  expect(rows).toBeGreaterThan(3);
  await expect(page.getByTestId('export-pptx')).toBeEnabled();

  const deck = await downloadDeck(page);
  expect(deck.name).toMatch(/^escalations-\d{4}-\d{2}-\d{2}\.pptx$/);
  expect(deck.text).toContain(`Escalated and overdue Issues · 1 of ${Math.min(rows, 40)}`);
  expect(deck.text).toContain('Days overdue');
  expect(deck.slides).toBeGreaterThanOrEqual(3 + Math.min(rows, 40)); // cover, overview (KPIs + both charts), table, one per Issue
  expect(errors).toEqual([]);
});

test('PowerPoint settings: leave a visual out and add slides per row, in the editor', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('team-stdCcb').click();
  await page.getByTestId('copy-report').click();
  await page.getByTestId('toggle-edit').click();

  const settings = page.getByTestId('deck-settings');
  await settings.locator('summary').click();
  await expect(settings.locator('summary')).toContainText('10 of 11 visuals, one slide per row for 1 table');
  // the long item table is out in the standard report: put it back; leave the late table out
  await settings.getByTestId('deck-visual-items').getByTestId('deck-include').check();
  await settings.getByTestId('deck-visual-late').getByTestId('deck-include').uncheck();
  await expect(settings.getByTestId('deck-visual-late').getByTestId('deck-per-row')).toBeDisabled();
  await settings.getByTestId('deck-visual-items').getByTestId('deck-per-row').check();
  await settings.getByTestId('deck-visual-items').getByTestId('deck-row-max').fill('3');
  await settings.getByTestId('deck-visual-items').getByTestId('deck-row-max').blur();
  await settings.getByTestId('deck-table-slides').fill('2');
  await settings.getByTestId('deck-table-slides').blur();
  await expect(settings.locator('summary')).toContainText('10 of 11 visuals, one slide per row for 2 tables');
  await page.getByTestId('save-board').click();
  await expect(page.getByTestId('board-problems')).toHaveCount(0);

  const deck = await downloadDeck(page);
  expect(deck.text).toContain('Open Change Actions and the items they change (2/2)');
  expect(deck.text).not.toContain('(3/2)');
  expect(deck.text).toContain('Open Change Actions and the items they change · 3 of 3');
  expect(deck.titles).not.toContain('Late Change Actions'); // left out (the KPI tile of that name stays)
  expect(deck.titles).toContain('Agenda: Change Actions waiting for approval');
  expect(errors).toEqual([]);
});

test('PowerPoint settings follow the visuals: a left-out table or one that is no longer a table gets no row slides', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByTestId('team-stdCcb').click();
  await page.getByTestId('copy-report').click();
  await page.getByTestId('toggle-edit').click();
  const settings = page.getByTestId('deck-settings');
  const summary = settings.locator('summary');
  await summary.click();
  const agenda = settings.getByTestId('deck-visual-agenda');

  // Leaving the agenda out ends its row slides, so the summary does not count them.
  await agenda.getByTestId('deck-include').uncheck();
  await expect(summary).toContainText('9 of 11 visuals');
  await expect(summary).not.toContainText('one slide per row');
  await agenda.getByTestId('deck-include').check();
  await expect(agenda.getByTestId('deck-per-row')).not.toBeChecked();
  await agenda.getByTestId('deck-per-row').check();
  await expect(summary).toContainText('one slide per row for 1 table');

  // Turning the agenda table into a bar chart drops its row slides; the board can still be saved.
  const card = page.locator('article.visual', { has: page.getByRole('heading', { name: 'Agenda: Change Actions waiting for approval', exact: true }) });
  await card.getByTestId('edit-visual').click();
  await page.getByTestId('report-pane').getByTestId('kind-bar').click();
  await page.getByTestId('pane-done').click();
  await expect(summary).not.toContainText('one slide per row');
  await expect(page.getByTestId('board-problems')).toHaveCount(0);
  await page.getByTestId('save-board').click();
  await expect(page.getByTestId('board-notice')).toContainText('Saved');
  expect(errors).toEqual([]);
});
