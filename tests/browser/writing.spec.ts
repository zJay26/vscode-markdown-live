import { test, expect, type Page } from '@playwright/test';

async function setDocument(page: Page, text: string) {
  await page.evaluate(text => window.markdownLiveTest.setDocument(text), text);
  await expect.poll(() => page.evaluate(() => window.markdownLiveTest.getText())).toBe(text);
}
const currentText = (page: Page) => page.evaluate(() => window.markdownLiveTest.getText());
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Markdown 可视化编辑区' })).toBeVisible();
});

test('formatting toolbar preserves selection and supports six heading levels', async ({ page }) => {
  await setDocument(page, 'hello\n\n<!-- keep -->\n');
  await page.locator('.markdown-content p').click();
  await page.keyboard.press('Home'); await page.keyboard.press('Shift+End');
  await page.locator('#format-bar').getByRole('button', { name: '粗体', exact: true }).click();
  await expect.poll(() => currentText(page)).toBe('**hello**\n\n<!-- keep -->\n');
  await expect(page.locator('#format-bar [data-action="bold"]')).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('段落样式', { exact: true }).selectOption('h4');
  await expect(page.locator('.markdown-content h4')).toHaveText('hello');
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await expect(page.locator('.markdown-content p')).toHaveText('hello');
  expect(await currentText(page)).toContain('<!-- keep -->');
});

test('case and whole word controls refresh counts and replacement targets', async ({ page }) => {
  await setDocument(page, 'cat Cat scatter cat_ cat\n');
  await page.getByRole('button', { name: '查找', exact: true }).click();
  await page.getByRole('textbox', { name: '查找全文' }).fill('cat');
  await expect(page.locator('#match-count')).toHaveText('1 / 5');
  await page.getByRole('button', { name: '全字匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('1 / 3');
  await page.getByRole('button', { name: '区分大小写', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('1 / 2');
  await page.getByRole('button', { name: '上一个匹配', exact: true }).click();
  await expect(page.locator('#match-count')).toHaveText('2 / 2');
  await page.getByRole('button', { name: '切换替换', exact: true }).click();
  await page.getByRole('textbox', { name: '替换为', exact: true }).fill('dog');
  await page.getByRole('button', { name: '全部替换', exact: true }).click();
  expect(await currentText(page)).toBe('dog Cat scatter cat_ dog\n');
  await expect(page.getByRole('button', { name: '替换', exact: true })).toBeDisabled();
});

test('match count stays current when the document changes', async ({ page }) => {
  await setDocument(page, 'same\n');
  await page.getByRole('button', { name: '查找', exact: true }).click();
  await page.getByRole('textbox', { name: '查找全文' }).fill('same');
  await page.locator('.markdown-content p').click(); await page.keyboard.press('End'); await page.keyboard.insertText(' same');
  await expect(page.locator('#match-count')).toHaveText('1 / 2');
  await page.keyboard.press('Escape'); await expect(page.locator('#find-bar')).toBeHidden();
});

test('outline filtering and focus mode do not change source', async ({ page }) => {
  const text = '# First\n\ntext\n\n## Second\n\n- [x] done\n- [ ] todo\n';
  await setDocument(page, text);
  await page.getByRole('button', { name: '大纲', exact: true }).click();
  await page.getByRole('searchbox', { name: '筛选章节' }).fill('second');
  await expect(page.locator('#headings button')).toHaveCount(1);
  await page.locator('#headings button').click();
  await expect(page.getByLabel('段落样式', { exact: true })).toHaveValue('h2');
  await page.keyboard.press('Control+Shift+f');
  await expect(page.locator('#format-bar')).toBeHidden(); await expect(page.locator('#outline')).toBeHidden();
  await expect(page.getByRole('button', { name: '退出专注', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#format-bar')).toBeVisible(); await expect(page.locator('#outline')).toBeVisible();
  await expect(page.locator('#document-stats')).toContainText('1/2 任务');
  expect(await currentText(page)).toBe(text);
});

test('source editing retains draft and view preferences together', async ({ page }) => {
  await setDocument(page, '# Section\n\nparagraph\n');
  await page.getByRole('button', { name: '大纲', exact: true }).click();
  await page.locator('.markdown-content p').click();
  await page.getByRole('button', { name: '段落源码', exact: true }).click();
  await expect(page.locator('.source-panel .cm-lineNumbers')).toBeVisible();
  await page.locator('.source-panel .cm-content').click(); await page.keyboard.press('Control+a'); await page.keyboard.insertText('**changed**');
  await page.keyboard.press('Escape');
  await expect(page.locator('.markdown-content strong')).toHaveText('changed');
  await expect(page.locator('#outline')).toBeVisible();
  expect(await currentText(page)).toBe('# Section\n\n**changed**\n');
});

test('copy code and Markdown use exact source without modifying the document', async ({ page }) => {
  const text = '# Code\n\n```js\nconst a = 1;\n```\n';
  await setDocument(page, text);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as any).copiedText = text; } } }));
  await page.getByRole('button', { name: '复制代码', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).copiedText)).toBe('const a = 1;');
  await page.getByRole('button', { name: '复制 Markdown', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).copiedText)).toBe(text);
  expect(await currentText(page)).toBe(text);
});

test('empty links and required image forms can be cancelled without errors', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await setDocument(page, 'text\n');
  await page.locator('.markdown-content p').click(); await page.keyboard.press('End'); await page.keyboard.press('Control+k');
  await page.getByRole('button', { name: '确定', exact: true }).click();
  await page.getByRole('button', { name: '＋ 插入', exact: true }).click();
  await page.getByRole('menuitem', { name: '图片' }).click();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(page.locator('#form-dialog')).toBeHidden();
  expect(errors).toEqual([]); expect(await currentText(page)).toBe('text\n');
});

test('keyboard help and empty document affordance remain accessible', async ({ page }) => {
  await setDocument(page, ''); await expect(page.locator('#empty-hint')).toBeVisible();
  await page.getByRole('button', { name: '快捷键帮助', exact: true }).click();
  await expect(page.getByRole('dialog', { name: '写作快捷键' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.locator('#help-dialog')).toBeHidden();
  await page.locator('.markdown-content p').click(); await page.keyboard.insertText('start');
  await expect(page.locator('#empty-hint')).toBeHidden();
});

test('preview undo remains persisted after reload', async ({ page }) => {
  await setDocument(page, 'original\n');
  await page.locator('.markdown-content p').click(); await page.keyboard.press('End'); await page.keyboard.insertText(' updated');
  await page.keyboard.press('Control+z'); await expect.poll(() => currentText(page)).toBe('original\n');
  await page.reload(); await expect(page.locator('.markdown-content')).toHaveText('original');
});

test('360px layout, find controls and outline navigation remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await setDocument(page, '# Compact\n\nA short document.\n\n## Details\n\nMore text.\n');
  await page.getByRole('button', { name: '大纲', exact: true }).click();
  await page.locator('#headings').getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.locator('#outline')).toBeHidden();
  await page.getByRole('button', { name: '查找', exact: true }).click();
  await page.getByRole('textbox', { name: '查找全文' }).fill('text');
  await expect(page.locator('#match-count')).toHaveText('1 / 1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: 'artifacts/editor-narrow.png' });
});

async function delayedHost(page: Page, draft?: string) {
  await page.addInitScript(({ draft }) => {
    const initial = { draft: draft ?? 'first\n', base: 'first\n', version: 1, ui: { outline: false, focus: false } };
    (window as any).savedViewState = JSON.parse(sessionStorage.getItem('host-test-state') ?? 'null') ?? initial;
    (window as any).hostRequests = [];
    window.acquireVsCodeApi = () => ({
      getState: () => (window as any).savedViewState,
      setState: value => { (window as any).savedViewState = structuredClone(value); sessionStorage.setItem('host-test-state', JSON.stringify(value)); },
      postMessage: message => {
        if (message.type === 'recover') (window as any).lastRecovery = message;
        (window as any).hostRequests.push(message);
        if (message.type === 'ready') queueMicrotask(() => window.postMessage({ type: 'document', text: sessionStorage.getItem('host-test-file') ?? 'first\n', version: 1, dirty: false, name: 'draft.md', settings: { fontSize: 16, lineHeight: 1.7, contentWidth: 900, assetsDirectory: 'assets' } }, '*'));
        // Deliberately leave edit requests pending to exercise reload recovery.
      },
    });
  }, { draft });
  await page.reload(); await expect(page.locator('.markdown-content')).toContainText('first');
}

test('edits made while awaiting the host are persisted with view preferences', async ({ page }) => {
  await delayedHost(page);
  await page.locator('.markdown-content p').click(); await page.keyboard.press('End');
  await page.keyboard.insertText(' one'); await page.keyboard.insertText(' two');
  await page.getByRole('button', { name: '大纲', exact: true }).click();
  const saved = await page.evaluate(() => (window as any).savedViewState);
  expect(saved).toMatchObject({ draft: 'first one two\n', base: 'first\n', ui: { outline: true } });
  await expect(page.locator('#sync-state')).toHaveText('同步中');
});

test('an unsynced empty draft is offered for recovery', async ({ page }) => {
  await delayedHost(page, '');
  await expect(page.locator('#conflict')).toBeVisible();
  await expect(page.locator('#conflict-reason')).toContainText('重载前未同步');
  expect(await page.evaluate(() => (window as any).savedViewState.draft)).toBe('');
});

test('recovers a local revert when the host applied the earlier in-flight edit', async ({ page }) => {
  await delayedHost(page);
  await page.locator('.markdown-content p').click(); await page.keyboard.press('End');
  await page.keyboard.insertText('X'); await page.keyboard.press('Backspace');
  await expect.poll(() => currentText(page)).toBe('first\n');
  await page.evaluate(() => sessionStorage.setItem('host-test-file', 'firstX\n'));
  await page.reload();
  await expect(page.locator('#conflict')).toBeVisible();
  expect(await page.evaluate(() => (window as any).savedViewState.draft)).toBe('first\n');
});

test('sends queued history and save requests in order after the edit acknowledgement', async ({ page }) => {
  await delayedHost(page);
  await page.locator('.markdown-content p').click(); await page.keyboard.press('End');
  await page.keyboard.insertText('X');
  for (const key of ['Control+z', 'Control+z', 'Control+Shift+z', 'Control+s']) await page.keyboard.press(key);
  await page.evaluate(() => {
    const edit = (window as any).hostRequests.find((m: any) => m.type === 'edit');
    window.postMessage({ type: 'ack', id: edit.id, version: 2, text: 'firstX\n', dirty: true }, '*');
  });
  await expect.poll(() => page.evaluate(() => (window as any).hostRequests.map((m: any) => m.type))).toEqual(['ready','edit','undo','undo','redo','save']);
});

test('editing source in a new empty paragraph keeps both neighbors', async ({ page }) => {
  await setDocument(page, 'first\r\n\r\nlast\r\n');
  await page.locator('.markdown-content p').first().click();
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Shift+m');
  const code = page.locator('.source-panel .cm-content');
  await expect(code).toHaveText('');
  await code.click(); await page.keyboard.insertText('middle\ncontinued'); await page.keyboard.press('Escape');
  await expect.poll(() => currentText(page)).toBe('first\r\n\r\nmiddle\r\ncontinued\r\n\r\nlast\r\n');
});

test('creates links at a caret and edits the full label across formatted spans', async ({ page }) => {
  await setDocument(page, 'prefix\n');
  await page.locator('.markdown-content p').click(); await page.keyboard.press('End'); await page.keyboard.press('Control+k');
  await page.getByLabel('显示文字').fill('link'); await page.getByLabel('链接地址', { exact: false }).fill('/first');
  await page.getByRole('button', { name: '确定', exact: true }).click();
  await expect(page.locator('.markdown-content a')).toHaveAttribute('href', '/first');
  await setDocument(page, 'prefix [one **two** three](/old) suffix\n');
  await page.locator('.markdown-content a strong').click(); await page.keyboard.press('Control+k');
  await expect(page.getByLabel('显示文字')).toHaveValue('one two three');
  await page.getByLabel('链接地址', { exact: false }).fill('/new');
  await page.getByRole('button', { name: '确定', exact: true }).click();
  await expect.poll(() => currentText(page)).toBe('prefix [one **two** three](/new) suffix\n');
  await page.locator('.markdown-content a strong').click(); await page.keyboard.press('Control+k');
  await page.getByLabel('显示文字').fill('renamed'); await page.getByRole('button', { name: '确定', exact: true }).click();
  await expect(page.locator('.markdown-content a')).toHaveText('renamed');
});

test('adopting the file waits for successful recovery and keeps the draft on failure', async ({ page }) => {
  await delayedHost(page, 'unsynced draft');
  await page.getByRole('button', { name: '采用文件版本' }).click();
  const recovery = await page.evaluate(() => (window as any).lastRecovery);
  expect(recovery.text).toBe('unsynced draft');
  await page.evaluate(id => window.postMessage({ type: 'recovered', id, error: '无法打开草稿' }, '*'), recovery.id);
  await expect(page.locator('#notice')).toHaveText('无法打开草稿');
  await expect(page.locator('#conflict')).toBeVisible();
  expect(await page.evaluate(() => (window as any).savedViewState.draft)).toBe('unsynced draft');
  await page.getByRole('button', { name: '采用文件版本' }).click();
  await page.evaluate(() => window.postMessage({ type: 'recovered', id: (window as any).lastRecovery.id }, '*'));
  await expect(page.locator('#conflict')).toBeHidden();
  expect(await page.evaluate(() => (window as any).savedViewState.draft)).toBeUndefined();
});

test('KaTeX radicals and stretchy accents keep their glyph height', async ({ page }) => {
  await setDocument(page, '$$\n\\sqrt{\\pi} + \\overrightarrow{AB}\n$$\n\n```mermaid\nflowchart LR\n A --> B\n```\n');
  const radical = page.locator('.formula-preview .katex .sqrt svg');
  await expect(radical).toHaveCount(1);
  expect(await radical.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(15);
  // KaTeX draws these wider than their box and crops them.
  expect(await radical.evaluate(el => getComputedStyle(el).maxWidth)).toBe('none');
  await expect(page.locator('.formula-preview > svg')).toHaveCSS('max-width', /%|px/);
});

test('the first outline click scrolls before the document has focus', async ({ page }) => {
  await setDocument(page, `# First\n\n${'paragraph\n\n'.repeat(60)}## Last\n\nend\n`);
  await page.getByRole('button', { name: '大纲', exact: true }).click();
  await page.locator('#headings button').last().click();
  await expect.poll(() => page.locator('#canvas').evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator('.markdown-content h2')).toBeInViewport();
});

test('source editors use the VS Code editor font', async ({ page }) => {
  await page.evaluate(() => document.documentElement.style.setProperty('--vscode-editor-font-family', '"Courier New"'));
  await setDocument(page, 'paragraph\n\n$$\nx\n$$\n');
  await page.getByRole('button', { name: '编辑公式', exact: true }).click();
  await expect(page.locator('.special-editor .cm-content')).toHaveCSS('font-family', '"Courier New"');
  await expect(page.locator('.special-editor .cm-gutters')).toHaveCSS('font-family', '"Courier New"');
});

test('select all inside a source editor stays inside it', async ({ page }) => {
  await setDocument(page, 'before\n\n$$\nx+y\n$$\n\nafter\n');
  // VS Code answers a Ctrl+A that reaches the webview window by selecting the whole page.
  await page.evaluate(() => window.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'a') setTimeout(() => document.execCommand('selectAll')); }));
  await page.getByRole('button', { name: '编辑公式', exact: true }).click();
  await expect(page.locator('.special-editor .cm-content')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a'); await page.waitForTimeout(100);
  await page.keyboard.insertText('z');
  await expect.poll(() => currentText(page)).toBe('before\n\n$$\nz\n$$\n\nafter\n');
  await page.keyboard.press('Escape');
  await page.locator('.markdown-content p').first().click();
  await page.getByRole('button', { name: '段落源码', exact: true }).click();
  await expect(page.locator('.source-panel .cm-content')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a'); await page.waitForTimeout(100);
  await page.keyboard.insertText('changed');
  await expect.poll(() => currentText(page)).toBe('changed\n\n$$\nz\n$$\n\nafter\n');
});
