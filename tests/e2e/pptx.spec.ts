import { test, expect } from '@playwright/test';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** PowerPoint export of a whole board (every tab, board filters, chart pictures). */
const url = pathToFileURL(fileURLToPath(new URL('../../dist/index.html', import.meta.url))).href;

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
