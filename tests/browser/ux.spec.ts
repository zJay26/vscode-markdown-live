import { expect, type Page, test } from '@playwright/test';

const text = (page: Page) => page.evaluate(() => window.markdownLiveTest.getText());
async function open(page: Page, source: string) {
  await page.goto('/');
  await expect(page.locator('.markdown-content')).toBeVisible();
  await page.evaluate(input => window.markdownLiveTest.setDocument(input), source);
  await expect.poll(() => text(page)).toBe(source);
}

test('the optional toolbar stays one short row without horizontal scroll', async ({ page }) => {
  await open(page, '# Split view\n\n正文\n');
  for (const width of [1200, 850, 760, 640, 600, 480, 440, 360]) {
    await page.setViewportSize({ width, height: 780 });
    const size = await page.evaluate(() => {
      const el = document.querySelector('.toolbar')!, footer = document.querySelector('footer')!;
      return { height: el.getBoundingClientRect().height, overflow: el.scrollWidth - el.clientWidth, footer: footer.getBoundingClientRect().height, below: footer.scrollWidth - footer.clientWidth };
    });
    expect(size, String(width)).toEqual({ height: expect.any(Number), overflow: 0, footer: expect.any(Number), below: 0 });
    expect(size.height).toBeLessThanOrEqual(36); expect(size.footer).toBeLessThanOrEqual(26);
  }
  await page.getByRole('button', { name: '段落源码', exact: true }).click();
  await expect(page.locator('.source-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '专注', exact: true }).click();
  await expect(page.getByRole('button', { name: '退出专注', exact: true })).toBeVisible();
  await expect(page.locator('.toolbar')).toBeHidden();
  expect(await text(page)).toBe('# Split view\n\n正文\n');
});

test('code highlighting, line numbers and folding preserve editable source', async ({ page }) => {
  const source = '```js\nconst n = 42;\nconsole.log(n);\n```\n';
  await open(page, source);
  await expect(page.locator('.code-block .tok-keyword')).toHaveText('const');
  await expect(page.locator('.code-lines')).toHaveText('1\n2');
  await page.getByRole('button', { name: '隐藏行号' }).click();
  await expect(page.locator('.code-lines')).toBeHidden();
  await page.getByRole('button', { name: '折叠代码' }).click();
  await expect(page.locator('.code-block pre')).toBeHidden();
  expect(await text(page)).toBe(source);
  await page.getByRole('button', { name: '展开代码' }).click();
  const language = page.getByLabel('代码语言');
  await language.fill('text'); await language.press('Enter');
  await expect(page.locator('.code-block .tok-keyword')).toHaveCount(0);
  await language.fill('ts'); await language.press('Enter');
  await expect.poll(() => text(page)).toBe(source.replace('```js', '```ts'));
  await page.locator('.tok-number').click(); await page.keyboard.press('End'); await page.keyboard.insertText(' // ok');
  await expect(page.locator('.tok-comment')).toHaveText('// ok');
  await expect.poll(() => text(page)).toContain('const n = 42; // ok');
});

test('lazy grammars load, and find reveals a folded code match', async ({ page }) => {
  const source = 'intro\n\n```python\ndef example():\n    return 13\n```\n';
  await open(page, source);
  await expect(page.locator('.code-block .tok-keyword').first()).toHaveText('def');
  await page.getByRole('button', { name: '折叠代码' }).click();
  await page.getByRole('button', { name: '查找', exact: true }).click();
  await page.getByLabel('查找全文').fill('example');
  await expect(page.locator('.code-block .search-match-current')).toBeVisible();
  const includeCode = page.getByRole('button', { name: '包含代码' });
  await expect(includeCode).toHaveAttribute('aria-pressed', 'true');
  await includeCode.click();
  await expect(page.locator('.code-block .search-match-current')).toHaveCount(0);
  await includeCode.click();
  await expect(page.locator('.code-block .search-match-current')).toBeVisible();
  expect(await text(page)).toBe(source);
});

test('math template insertion respects the selection and completion keeps the suffix', async ({ page }) => {
  await open(page, '$$\na+b+c\n$$\n');
  await page.getByRole('button', { name: '编辑公式' }).click();
  await page.keyboard.press('Home'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.getByLabel('插入模板').selectOption({ label: '分式' });
  await expect.poll(() => text(page)).toBe('$$\na+\\frac{a}{b}+c\n$$\n');
  await page.keyboard.press('Home'); await page.keyboard.type('\\sqr');
  const hint = page.locator('.cm-tooltip-autocomplete [role="option"]').first();
  await expect(hint).toContainText('sqrt'); await hint.click();
  await expect.poll(() => text(page)).toBe('$$\n\\sqrt{}a+\\frac{a}{b}+c\n$$\n');
});

test('diagram templates require explicit acceptance and support cancel', async ({ page }) => {
  const source = '```mermaid\nflowchart LR\n A --> B\n```\n';
  await open(page, source);
  await page.getByRole('button', { name: '编辑 Mermaid 图表' }).click();
  const menu = page.getByLabel('插入模板');
  await menu.selectOption({ label: '时序图' });
  expect(await text(page)).toBe(source);
  await page.getByRole('button', { name: '取消' }).click();
  expect(await text(page)).toBe(source);
  await menu.selectOption({ label: '时序图' });
  await page.getByRole('button', { name: '替换整图' }).click();
  await expect.poll(() => text(page)).toContain('sequenceDiagram');
  await page.keyboard.press('Escape'); await page.keyboard.press('Control+z');
  await expect.poll(() => text(page)).toBe(source);
});

test('offscreen formula rendering waits for the viewport and stays out of Markdown', async ({ page }) => {
  const source = 'first $x$\n\n' + 'paragraph\n\n'.repeat(140) + 'last $y$\n';
  await open(page, source);
  await expect(page.locator('.formula-preview').first().locator('.katex')).toBeVisible();
  const last = page.locator('.formula-preview').last();
  await expect(last.locator('.katex')).toHaveCount(0);
  await last.scrollIntoViewIfNeeded();
  await expect(last.locator('.katex')).toBeVisible();
  expect(await text(page)).toBe(source);
});

test('inline formula controls fit a narrow page even at the end of a line', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await open(page, '在这段文字的末尾添加一个公式 $x$\n');
  await page.getByRole('button', { name: '编辑公式' }).click();
  const bounds = await page.locator('.special-editor').boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(360);
  await page.getByRole('button', { name: '完成' }).click();
});

test('host conflicts close nested editors and lock code language controls', async ({ page }) => {
  await page.addInitScript(() => {
    const text = '$x$\n\n```js\nconst n = 42;\n```\n';
    let state: unknown;
    window.acquireVsCodeApi = () => ({
      getState: () => state,
      setState: next => { state = next; },
      postMessage: message => {
        if (message.type === 'ready') window.postMessage({
          type: 'document', text, version: 1, dirty: false, name: 'draft.md',
          settings: { fontSize: 16, lineHeight: 1.7, contentWidth: 900, assetsDirectory: 'assets' },
        }, '*');
        if (message.type === 'edit') window.postMessage({
          type: 'conflict', id: message.id, text, version: 2, dirty: false, reason: '冲突',
        }, '*');
      },
    });
  });
  await page.goto('/');
  const formula = page.getByRole('button', { name: '编辑公式' });
  await formula.click();
  await expect(page.locator('.special-editor')).toBeVisible();
  await page.keyboard.insertText('y');
  await expect(page.locator('#conflict')).toBeVisible();
  await expect(page.locator('.special-editor')).toHaveCount(0);
  await formula.press('Enter');
  await expect(page.locator('.special-editor')).toHaveCount(0);
  await expect(page.getByLabel('代码语言')).not.toBeEditable();
});

test('English controls switch live without translating document text, filenames or formulas', async ({ page }) => {
  const source = '# 大纲\n\n段落源码\n\n$x$\n\n```js\nconst value = "复制";\n```\n';
  await open(page, source);
  const setLanguage = (language: 'en' | 'zh') => page.evaluate(({ language, text }) => {
    window.dispatchEvent(new MessageEvent('message', { data: {
      type: 'document', text, version: 2, name: '段落源码', dirty: false,
      settings: { language, fontSize: 16, lineHeight: 1.7, contentWidth: 900, assetsDirectory: 'assets' },
    } }));
  }, { language, text: source });
  await setLanguage('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.markdown-content h1')).toHaveText('大纲');
  await expect(page.locator('.markdown-content p').first()).toHaveText('段落源码');
  await expect(page.locator('.code-block code')).toHaveText('const value = "复制";');
  await expect(page.getByRole('button', { name: 'Block source' })).toBeVisible();
  await expect(page.getByLabel('Code language')).toHaveValue('js');
  await expect(page.getByRole('button', { name: 'Fold code' })).toBeVisible();
  await page.getByRole('button', { name: 'Outline', exact: true }).click();
  await expect(page.locator('#headings button')).toContainText('大纲');
  await page.getByRole('button', { name: 'Edit equation' }).click();
  await expect(page.getByRole('combobox', { name: 'Insert template' })).toContainText('Fraction');
  await expect(page.getByLabel('Source editor')).toHaveText('x');
  await setLanguage('zh');
  await expect(page.getByRole('combobox', { name: '插入模板' })).toContainText('分式');
  await expect(page.getByLabel('源码编辑区')).toHaveText('x');
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.getByRole('button', { name: '段落源码', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '折叠代码' })).toBeVisible();
  expect(await text(page)).toBe(source);
});

test('keyboard hints use macOS bindings and respect the focus shortcut setting', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }));
  const source = 'text\n';
  await open(page, source);
  const configure = (focusShortcut: boolean) => page.evaluate(({ focusShortcut, text }) => {
    window.dispatchEvent(new MessageEvent('message', { data: {
      type: 'document', text, version: 2, name: 'test.md', dirty: false,
      settings: { language: 'en', focusShortcut, fontSize: 16, lineHeight: 1.7, contentWidth: 900, assetsDirectory: 'assets' },
    } }));
  }, { focusShortcut, text: source });
  await configure(false);
  await expect(page.locator('.toolbar [data-action="focus"]')).toHaveAttribute('title', 'Focus mode');
  await expect(page.locator('[data-action="find"]')).toHaveAttribute('title', 'Find and replace (Cmd+F)');
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(page.locator('#focus-shortcut')).toBeHidden();
  await configure(true);
  await expect(page.locator('#focus-shortcut')).toBeVisible();
  await expect(page.locator('#focus-shortcut')).toContainText('Cmd');
  await expect(page.locator('.toolbar [data-action="focus"]')).toHaveAttribute('title', 'Focus mode (Cmd+Shift+F)');
  expect(await text(page)).toBe(source);
});
