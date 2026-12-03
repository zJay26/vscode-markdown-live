import { test, expect, type Page } from '@playwright/test';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6P6sAAAAASUVORK5CYII=';

async function setDocument(page: Page, text: string) {
  await page.evaluate(text => window.markdownLiveTest.setDocument(text), text);
  await expect.poll(() => page.evaluate(() => window.markdownLiveTest.getText())).toBe(text);
}
const currentText = (page: Page) => page.evaluate(() => window.markdownLiveTest.getText());

async function activeMatchVisibility(page: Page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('canvas')!;
    const findBar = document.getElementById('find-bar')!;
    const active = document.querySelector<HTMLElement>('.search-match-current');
    if (!active) return null;
    const c = canvas.getBoundingClientRect();
    const f = !findBar.hidden ? findBar.getBoundingClientRect() : null;
    const a = active.getBoundingClientRect();
    const topLimit = f ? Math.max(c.top, f.bottom) : c.top;
    return {
      text: active.textContent,
      scrollTop: canvas.scrollTop,
      top: a.top,
      bottom: a.bottom,
      canvasTop: c.top,
      canvasBottom: c.bottom,
      topLimit,
      visible: a.top >= topLimit - 2 && a.bottom <= c.bottom + 2,
      blockText: active.closest('p,h1,h2,h3,h4,h5,h6,pre,li,td,th')?.textContent ?? '',
    };
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Markdown 可视化编辑区' })).toBeVisible();
});

test('counts only visible matches without double-counting Pandoc figures, captions, or links', async ({ page }) => {
  const doc = [
    '# 实验报告',
    '',
    '::: {custom-style="Figure"}',
    `![图 1 | 示例图注](${pixel})`,
    ':::',
    '',
    '::: {custom-style="Caption"}',
    '图 1 | 示例图注',
    ':::',
    '',
    '::: {custom-style="Figure"}',
    `![图 2 | 示例图注](${pixel})`,
    ':::',
    '',
    '::: {custom-style="Caption"}',
    '图 2 | 示例图注',
    ':::',
    '',
    '详情见 [示例图注](#示例图注 "示例图注")。',
    '',
    '<!-- 示例图注 -->',
    '',
  ].join('\n');
  await setDocument(page, doc);
  await page.locator('.markdown-content h1').click();
  await page.keyboard.press('Control+f');
  await expect(page.locator('#find-bar')).toBeVisible();
  await expect(page.locator('#replace-row')).toBeHidden();
  await page.locator('#search').fill('示例图注');

  // Exactly 3 visible occurrences (Caption 1, Caption 2, link label) — never double-counted.
  await expect(page.locator('#match-count')).toHaveText('1 / 3');
  await expect(page.locator('.search-match')).toHaveCount(3);
  await expect(page.locator('.search-match-current')).toHaveCount(1);
  expect((await activeMatchVisibility(page))?.blockText).toContain('图 1');

  // Single click on ↓ advances directly to the next distinct visible item.
  await page.getByRole('button', { name: '下一个匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('2 / 3');
  expect((await activeMatchVisibility(page))?.blockText).toContain('图 2');

  await page.getByRole('button', { name: '下一个匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('3 / 3');
  expect((await activeMatchVisibility(page))?.blockText).toContain('详情见');

  // Hidden Markdown syntax and attributes return no results.
  await page.locator('#search').fill('custom-style');
  await expect(page.locator('#match-count')).toHaveText('无结果');
  await expect(page.locator('#search-box')).toHaveAttribute('data-empty', 'true');
});

test('navigating with ↓, Enter, F3 scrolls viewport to follow matches in long documents and inside lists/tables', async ({ page }) => {
  const sections: string[] = [];
  for (let i = 0; i < 55; i++) {
    sections.push(`## 第 ${i} 节\n`);
    if (i === 0) sections.push('首节目标词用于验证初始定位。\n');
    else if (i === 20) {
      const items = Array.from({ length: 22 }, (_, k) =>
        k === 0 ? '- 列表首项包含目标词\n' : k === 20 ? '- 列表深处包含目标词\n' : `- 普通列表项 ${k} 用于撑开列表高度\n`
      ).join('');
      sections.push(items);
    } else if (i === 38) {
      const rows = Array.from({ length: 16 }, (_, r) =>
        r === 14 ? '| 14 | 表格深处目标词 |\n' : `| ${r} | 普通表格内容 |\n`
      ).join('');
      sections.push(`| 序号 | 内容 |\n| --- | --- |\n${rows}`);
    } else if (i === 52) {
      sections.push('文末目标词用于验证回绕滚动。\n');
    } else {
      sections.push(`这是第 ${i} 节的常规说明文字，用来拉长页面确保跨屏滚动。\n`);
    }
  }
  await setDocument(page, sections.join('\n'));
  await page.locator('.markdown-content h2').first().click();

  // Opening floating find bar must not shift canvas height/layout.
  const canvasTopBefore = await page.locator('#canvas').evaluate(el => el.getBoundingClientRect().top);
  await page.keyboard.press('Control+f');
  await expect(page.locator('#search')).toBeFocused();
  expect(await page.locator('#canvas').evaluate(el => el.getBoundingClientRect().top)).toBe(canvasTopBefore);

  await page.locator('#search').fill('目标词');
  await expect(page.locator('#match-count')).toHaveText('1 / 5');
  await expect(page.locator('#search')).toBeFocused();

  const first = (await activeMatchVisibility(page))!;
  expect(first.visible).toBe(true);
  expect(first.blockText).toContain('首节目标词');

  // Step 2: first match inside tall list (focus remains in #search, page must scroll!).
  await page.getByRole('button', { name: '下一个匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('2 / 5');
  await expect(page.locator('#search')).toBeFocused();
  const second = (await activeMatchVisibility(page))!;
  expect(second.scrollTop).toBeGreaterThan(first.scrollTop + 400);
  expect(second.visible).toBe(true);
  expect(second.blockText).toContain('列表首项');

  // Step 3: second match deep inside the SAME list (must advance & scroll to item 20!).
  await page.getByRole('button', { name: '下一个匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('3 / 5');
  const third = (await activeMatchVisibility(page))!;
  expect(third.scrollTop).toBeGreaterThan(second.scrollTop + 150);
  expect(third.visible).toBe(true);
  expect(third.blockText).toContain('列表深处');

  // Step 4: match deep inside a table via Enter.
  await page.keyboard.press('Enter');
  await expect(page.locator('#match-count')).toHaveText('4 / 5');
  const fourth = (await activeMatchVisibility(page))!;
  expect(fourth.scrollTop).toBeGreaterThan(third.scrollTop + 400);
  expect(fourth.visible).toBe(true);
  expect(fourth.blockText).toContain('表格深处');

  // Step 5: near end of document via F3.
  await page.keyboard.press('F3');
  await expect(page.locator('#match-count')).toHaveText('5 / 5');
  const fifth = (await activeMatchVisibility(page))!;
  expect(fifth.scrollTop).toBeGreaterThan(fourth.scrollTop + 300);
  expect(fifth.visible).toBe(true);
  expect(fifth.blockText).toContain('文末目标词');

  // Wrap around back to match 1 via ↓.
  await page.getByRole('button', { name: '下一个匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('1 / 5');
  const wrapped = (await activeMatchVisibility(page))!;
  expect(wrapped.scrollTop).toBeLessThan(200);
  expect(wrapped.visible).toBe(true);
  expect(wrapped.blockText).toContain('首节目标词');

  // Manually scroll away and hit Shift+F3 to jump back to match 5.
  await page.locator('#canvas').evaluate(el => { el.scrollTop = 1000; });
  await page.keyboard.press('Shift+F3');
  await expect(page.locator('#match-count')).toHaveText('5 / 5');
  const backToFifth = (await activeMatchVisibility(page))!;
  expect(backToFifth.visible).toBe(true);
  expect(backToFifth.blockText).toContain('文末目标词');
});

test('viewport scrolling works accurately while zoomed at 150%', async ({ page }) => {
  const doc = Array.from({ length: 40 }, (_, i) =>
    i === 0 ? '# 顶部\n\n焦点词开始\n' : i === 35 ? '## 远端\n\n焦点词结束\n' : `## 章节 ${i}\n\n占位段落 ${i}。\n`
  ).join('\n');
  await setDocument(page, doc);
  await page.locator('.markdown-content p').first().hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -500);
  await page.keyboard.up('Control');
  await expect(page.locator('#content-zoom')).toHaveText('150%');

  await page.keyboard.press('Control+f');
  await page.locator('#search').fill('焦点词');
  await expect(page.locator('#match-count')).toHaveText('1 / 2');

  await page.getByRole('button', { name: '下一个匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('2 / 2');
  const second = (await activeMatchVisibility(page))!;
  expect(second.scrollTop).toBeGreaterThan(1000);
  expect(second.visible).toBe(true);
  expect(second.blockText).toContain('焦点词结束');
});

test('VS Code ergonomics: selection seeding, Alt+C/Alt+W, single replace preserving marks/links, and Esc handoff', async ({ page }) => {
  const original = '第一处 **cat** 与 [cat](https://example.com/cat) 与 Cat。\n\n<!-- keep cat -->\n';
  await setDocument(page, original);

  // Select "cat" inside the first bold word with keyboard and press Ctrl+F -> auto-seeds search!
  await page.locator('.markdown-content p').click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('#selection-stats')).toHaveText('已选 3 字符');
  await page.keyboard.press('Control+f');
  await expect(page.locator('#search')).toHaveValue('cat');
  await expect(page.locator('#match-count')).toHaveText('1 / 3');

  // Alt+C toggles case sensitive (drops "Cat").
  await page.keyboard.press('Alt+c');
  await expect(page.locator('#match-count')).toHaveText('1 / 2');

  // Ctrl+H expands replace and focuses #replacement.
  await page.keyboard.press('Control+h');
  await expect(page.locator('#replace-row')).toBeVisible();
  await expect(page.locator('#replacement')).toBeFocused();

  // Single replace with self-containing string "cat!" must advance to the second match without looping!
  await page.locator('#replacement').fill('cat!');
  await page.keyboard.press('Enter');
  await expect(page.locator('#match-count')).toHaveText('2 / 2');
  // Bold formatting preserved!
  await expect.poll(() => currentText(page)).toBe('第一处 **cat!** 与 [cat](https://example.com/cat) 与 Cat。\n\n<!-- keep cat -->\n');

  // Second replace edits only link label, keeping href and HTML comment untouched!
  await page.keyboard.press('Enter');
  await expect.poll(() => currentText(page)).toBe('第一处 **cat!** 与 [cat!](https://example.com/cat) 与 Cat。\n\n<!-- keep cat -->\n');

  // Escape closes find bar and keeps editor focused with current match selected.
  await page.keyboard.press('Escape');
  await expect(page.locator('#find-bar')).toBeHidden();
  await expect(page.locator('.markdown-content')).toBeFocused();
});

test('IME composition in search box waits for compositionend before jumping', async ({ page }) => {
  await setDocument(page, '第一段\n\n' + '占位\n\n'.repeat(40) + '图注内容\n');
  await page.keyboard.press('Control+f');
  const search = page.locator('#search');
  await search.evaluate(el => {
    const input = el as HTMLInputElement;
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    input.value = 'tuzhu';
    input.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: 'tuzhu' }));
  });
  await expect(page.locator('#match-count')).toHaveText('');
  await search.evaluate(el => {
    const input = el as HTMLInputElement;
    input.value = '图注';
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '图注' }));
  });
  await expect(page.locator('#match-count')).toHaveText('1 / 1');
  const hit = (await activeMatchVisibility(page))!;
  expect(hit.visible).toBe(true);
  expect(hit.blockText).toContain('图注内容');
});
