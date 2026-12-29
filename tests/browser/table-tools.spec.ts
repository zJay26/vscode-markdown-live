import { expect, test, type Page } from '@playwright/test';

const original = '| ID | Value |\n| :--- | ---: |\n| A | 10 |\n| B | 20 |\n';
const read = (page: Page) => page.evaluate(() => window.markdownLiveTest.getText());

async function action(page: Page, id: string) {
  await page.locator('#table-more').click();
  await page.locator('[data-table-action="' + id + '"]').click();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.markdown-content')).toBeVisible();
  await page.evaluate(text => window.markdownLiveTest.setDocument(text), original);
  await expect(page.locator('table td')).toHaveCount(4);
});

test('moves a row and column, keeping the header and alignment, then undoes both', async ({ page }) => {
  await page.locator('td').first().click();
  await action(page, 'row-down');
  await expect(page.locator('td')).toHaveText(['B', '20', 'A', '10']);
  await page.locator('td').first().click();
  await action(page, 'col-right');
  await expect(page.locator('th')).toHaveText(['Value', 'ID']);
  await expect(page.locator('th').first()).toHaveCSS('text-align', 'right');
  await expect(page.locator('td')).toHaveText(['20', 'B', '10', 'A']);
  const moved = await read(page);
  expect(moved).toMatch(/\|\s*Value\s*\|\s*ID\s*\|/);
  expect(moved).toMatch(/\|\s*-+:\s*\|\s*:-+\s*\|/);
  await page.keyboard.press('Control+z');
  await expect(page.locator('td')).toHaveText(['B', '20', 'A', '10']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => read(page)).toBe(original);
});

test('rectangle selection, TSV and clearing preserve the table structure', async ({ page }) => {
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { (window as any).lastTSV = text; }
    } });
  });
  await page.locator('td').first().click();
  await action(page, 'select-row');
  await expect(page.locator('td.selectedCell')).toHaveCount(2);
  await action(page, 'copy-tsv');
  await expect.poll(() => page.evaluate(() => (window as any).lastTSV)).toBe('A\t10');
  await action(page, 'clear');
  await expect(page.locator('td')).toHaveText(['', '', 'B', '20']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => read(page)).toBe(original);
  await page.locator('td').first().click();
  await action(page, 'select-all');
  await action(page, 'copy-tsv');
  await expect.poll(() => page.evaluate(() => (window as any).lastTSV)).toBe('ID\tValue\nA\t10\nB\t20');
});

test('dragging a column edge only resizes the view at non-default zoom', async ({ page }) => {
  const cell = page.locator('td').first();
  await cell.click();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await expect(page.locator('#content-zoom')).toHaveText('120%');
  const bounds = (await cell.boundingBox())!;
  const x = bounds.x + bounds.width - 1, y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 80, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await cell.boundingBox())!.width).toBeLessThan(bounds.width - 65);
  expect(await read(page)).toBe(original);
  await action(page, 'reset-width');
  await expect.poll(async () => Math.abs((await cell.boundingBox())!.width - bounds.width)).toBeLessThan(3);
  expect(await read(page)).toBe(original);
});

test('source toggle returns to the original table cell and character', async ({ page }) => {
  await page.locator('td').last().click();
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Control+Shift+m');
  await expect(page.locator('.source-panel .cm-content')).toBeFocused();
  await page.keyboard.insertText('7');
  await page.keyboard.press('Escape');
  await expect(page.locator('td').last()).toHaveText('270');
  await page.keyboard.insertText('8');
  await expect.poll(() => read(page)).toBe(original.replace('20', '2780'));
});

test('dragging selects a rectangle and Delete clears only those cells', async ({ page }) => {
  const from = (await page.locator('td').first().boundingBox())!;
  const to = (await page.locator('td').nth(2).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('td.selectedCell')).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(page.locator('td')).toHaveText(['', '10', '', '20']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => read(page)).toBe(original);
});

test('narrow screens keep table actions visible and prevent moving a header row', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 560 });
  await page.locator('th').first().click();
  await expect(page.locator('#table-more')).toBeInViewport();
  await page.locator('#table-more').click();
  await expect(page.locator('[data-table-action="row-down"]')).toBeDisabled();
  await expect(page.locator('[data-table-action="clear"]')).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(page.locator('#table-actions')).toBeHidden();
  await expect(page.locator('.markdown-content')).toBeFocused();
  await page.locator('#table-more').click();
  await page.locator('#table-more').click();
  await expect(page.locator('#table-actions')).toBeHidden();
  expect(await read(page)).toBe(original);
});
