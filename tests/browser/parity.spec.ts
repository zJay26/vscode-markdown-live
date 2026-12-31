import { expect, test, type Page } from '@playwright/test';
import type { ClientMessage, HostMessage, Settings } from '../../src/shared/protocol';

const settings: Settings = { fontSize: 16, lineHeight: 1.7, contentWidth: 900, assetsDirectory: 'assets', historyAck: true, focusShortcut: false, language: 'zh', toolbar: false, theme: 'auto' };
const current = (page: Page) => page.evaluate(() => window.markdownLiveTest.getText());
const sent = (page: Page) => page.evaluate(() => (window as any).outgoing as ClientMessage[]);
const send = (page: Page, message: HostMessage) => page.evaluate(m => window.dispatchEvent(new MessageEvent('message', { data: m })), message);
/** A host that accepts every edit, like VS Code does. */
async function open(page: Page, text: string, options: Partial<Settings> = {}, body = 'vscode-light') {
  const message = { type: 'document', version: 1, text, dirty: false, name: 'note.md', settings: { ...settings, ...options } };
  await page.addInitScript(({ message, body }) => {
    const host = window as any; host.outgoing = []; let version = 1;
    document.addEventListener('DOMContentLoaded', () => document.body.classList.add(body));
    window.acquireVsCodeApi = () => ({
      getState: () => host.saved, setState: (s: unknown) => { host.saved = structuredClone(s); },
      postMessage(m: any) {
        host.outgoing.push(m);
        if (m.type === 'ready') queueMicrotask(() => window.postMessage(message, '*'));
        if (m.type === 'edit') queueMicrotask(() => window.postMessage({ type: 'ack', id: m.id, version: ++version, dirty: true }, '*'));
        if (m.type === 'setting') { (message.settings as any)[m.name] = m.value; queueMicrotask(() => window.postMessage({ ...message, text: host.markdownLiveTest.getText(), version }, '*')); }
        if (m.type === 'linkTargets') queueMicrotask(() => window.postMessage({ type: 'linkTargets', id: m.id, items: m.query.includes('gu') ? [{ path: 'docs/guide.md', label: 'docs/guide.md' }] : [] }, '*'));
      },
    });
  }, { message, body });
  await page.goto('/');
  await expect(page.locator('.markdown-content')).toBeVisible();
}
const select = (page: Page, text: string) => page.evaluate(text => {
  const { view } = window.markdownLiveTest; let from = -1;
  view.state.doc.descendants((n: any, p: number) => { if (from < 0 && n.isText && n.text.includes(text)) from = p + n.text.indexOf(text); });
  view.focus();
  view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, from, from + text.length)));
}, text);

test('the document starts at the top; tools are on the selection and in the footer', async ({ page }) => {
  await open(page, '# 标题\n\n第一段文字\n\n第二段\n');
  await expect(page.locator('.toolbar')).toBeHidden();
  expect((await page.locator('.markdown-content h1').boundingBox())!.y).toBeLessThan(45);
  expect((await page.locator('footer').boundingBox())!.height).toBeLessThanOrEqual(26);
  await select(page, '第一段');
  const bubble = page.locator('#bubble');
  await expect(bubble).toBeVisible();
  const box = (await bubble.boundingBox())!, line = (await page.locator('.markdown-content p').first().boundingBox())!;
  expect(box.y + box.height <= line.y + 4 || box.y >= line.y + line.height - 4).toBe(true);
  await bubble.getByRole('button', { name: '标题 2' }).click();
  await expect.poll(() => current(page)).toBe('# 标题\n\n## 第一段文字\n\n第二段\n');
  await expect(bubble.getByRole('button', { name: '标题 2' })).toHaveAttribute('aria-pressed', 'true');
  await bubble.getByRole('button', { name: '标题 2' }).click();
  await expect.poll(() => current(page)).toBe('# 标题\n\n第一段文字\n\n第二段\n');
  await bubble.getByRole('button', { name: '引用' }).click();
  await expect.poll(() => current(page)).toContain('> 第一段文字');
  await bubble.getByRole('button', { name: '引用' }).click();
  await expect.poll(() => current(page)).toBe('# 标题\n\n第一段文字\n\n第二段\n');
});
test('title bar commands work without the toolbar, which can be brought back', async ({ page }) => {
  await open(page, '# 标题\n\n正文\n');
  await select(page, '正文');
  await send(page, { type: 'command', action: 'insert' });
  const menu = (await page.locator('#insert-menu').boundingBox())!, caret = (await page.locator('.markdown-content p').boundingBox())!;
  expect(Math.abs(menu.y - caret.y - caret.height)).toBeLessThan(20);
  await page.keyboard.press('Escape');
  await send(page, { type: 'command', action: 'toolbar' });
  await expect(page.locator('.toolbar')).toBeVisible();
  await send(page, { type: 'command', action: 'focus' });
  await expect(page.locator('.toolbar')).toBeHidden();
  await page.getByRole('button', { name: '退出专注', exact: true }).click();
  await expect(page.locator('.toolbar')).toBeVisible();
});

test('the theme button always changes something first and diagrams follow', async ({ page }) => {
  await open(page, '正文\n\n```mermaid\nflowchart LR\n A --> B\n```\n', {}, 'vscode-dark');
  const root = page.locator('html'), node = page.locator('.formula-preview svg .node rect').first();
  await expect(root).toHaveAttribute('data-appearance', 'dark');
  await expect(node).toBeVisible();
  const fill = () => node.evaluate(el => getComputedStyle(el).fill);
  const dark = await fill();
  await page.locator('#theme-toggle').click();
  await expect(root).toHaveAttribute('data-palette', 'light');
  await expect(page.locator('#editor')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(root).toHaveCSS('color-scheme', 'light');
  await expect.poll(fill).not.toBe(dark);
  await page.locator('#theme-toggle').click();
  await expect(root).toHaveAttribute('data-appearance', 'dark');
  await expect(root).not.toHaveAttribute('data-palette', /.+/);
  await page.locator('#theme-toggle').click();
  expect((await sent(page)).filter(m => m.type === 'setting').map(m => (m as any).value)).toEqual(['light', 'dark', 'auto']);
  await page.evaluate(() => { document.body.className = 'vscode-light'; });
  await expect(root).toHaveAttribute('data-appearance', 'light');
  expect(await current(page)).toContain('A --> B');
});

test('changes and problems sit beside the text and leave the document alone', async ({ page }) => {
  const text = '# T\n\n1. one\n2. two\n\n[a link](gone.md) end\n\n```js\nx\ny\n```\n';
  await open(page, text);
  const at = (part: string) => ({ from: text.indexOf(part), to: text.indexOf(part) + part.length });
  const message: HostMessage = { type: 'annotations', version: 1, changes: [{ kind: 'added', ...at('2. two') }, { kind: 'modified', ...at('y') }, { kind: 'deleted', from: at('[a link').from, to: at('[a link').from }], problems: [{ ...at('gone.md'), severity: 1, message: '找不到文件' }] };
  await send(page, message);
  await expect(page.locator('.change')).toHaveCount(3);
  const bar = (await page.locator('.change-added').boundingBox())!, item = (await page.locator('li').nth(1).boundingBox())!, before = (await page.locator('li').first().boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(before.y + before.height - 4);
  expect(Math.abs(bar.y + bar.height - item.y - item.height)).toBeLessThan(6);
  await expect(page.locator('.problem')).toHaveText('a link');
  await expect(page.locator('.problem').first()).toHaveAttribute('title', '找不到文件');
  await page.keyboard.press('F8');
  await expect(page.locator('#notice')).toHaveText('找不到文件');
  await page.locator('.change-added').click();
  expect((await sent(page)).at(-1)).toEqual({ type: 'openChanges' });
  // Offsets of an older version must not be drawn on newer text.
  await page.locator('h1').click(); await page.keyboard.press('End'); await page.keyboard.type('itle');
  await expect.poll(() => current(page)).toContain('# Title');
  await expect(page.locator('.problem')).toHaveText('a link');
  await send(page, { ...message, problems: [] });
  await expect(page.locator('.problem')).toHaveCount(1);
  expect(await current(page)).toBe(text.replace('# T', '# Title'));
});

test('blocks, items and rows move, copy and disappear with the usual shortcuts', async ({ page }) => {
  await open(page, 'one\n\ntwo\n\n* a\n* b\n    * c\n');
  await select(page, 'two'); await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => current(page)).toBe('two\n\none\n\n* a\n* b\n    * c\n');
  await page.keyboard.press('Shift+Alt+ArrowDown');
  await expect.poll(() => current(page)).toBe('two\n\ntwo\n\none\n\n* a\n* b\n    * c\n');
  await page.keyboard.press('Control+Shift+K');
  await expect.poll(() => current(page)).toBe('two\n\none\n\n* a\n* b\n    * c\n');
  await select(page, 'b'); await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => current(page)).toBe('two\n\none\n\n* b\n    * c\n* a\n');
});

test('read-only mode blocks every edit but keeps links, find and copying', async ({ page }) => {
  await open(page, '- [ ] task [site](https://example.org)\n');
  await page.getByRole('button', { name: '直接编辑' }).click();
  await expect(page.locator('.markdown-content')).toHaveAttribute('contenteditable', 'false');
  await page.locator('li').click({ position: { x: 4, y: 12 } });
  await send(page, { type: 'command', action: 'bold' });
  await page.locator('.markdown-content a').click();
  expect((await sent(page)).filter(m => m.type === 'edit')).toHaveLength(0);
  expect((await sent(page)).at(-1)).toEqual({ type: 'openLink', href: 'https://example.org' });
  expect(await current(page)).toBe('- [ ] task [site](https://example.org)\n');
  await page.getByRole('button', { name: '只读', exact: true }).click();
  await select(page, 'task'); await page.keyboard.press('Control+b');
  await expect.poll(() => current(page)).toContain('**task**');
});

test('a file without write permission opens locked and stays locked', async ({ page }) => {
  await open(page, 'text\n', { readOnly: true });
  await expect(page.locator('.markdown-content')).toHaveAttribute('contenteditable', 'false');
  await page.getByRole('button', { name: '只读', exact: true }).click();
  await expect(page.locator('#notice')).toContainText('此文件只读');
  await expect(page.locator('.markdown-content')).toHaveAttribute('contenteditable', 'false');
});

test('HTML is shown safely, opens as source and details fold without edits', async ({ page }) => {
  const requests: string[] = []; page.on('request', r => { if (r.url().includes('evil')) requests.push(r.url()); });
  const text = '<p align="center" onclick="window.bad=1"><b>Hi</b><script>window.bad=1</script><img src="x" onerror="window.bad=1"><iframe src="https://evil.invalid"></iframe></p>\n\n<details>\n<summary>更多</summary>\n\ninside\n\n</details>\n\nend\n';
  await open(page, text);
  const block = page.locator('.html-block');
  await expect(block.locator('b')).toHaveText('Hi');
  await expect(block.locator('script, iframe, [onclick], [onerror]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).bad)).toBeUndefined(); expect(requests).toEqual([]);
  await page.getByRole('button', { name: '折叠或展开' }).click();
  await expect(page.getByText('inside')).toBeHidden(); await expect(page.getByText('end')).toBeVisible();
  // Searching for hidden text opens the section again.
  await page.keyboard.press('Control+f'); await page.locator('#search').fill('inside');
  await expect(page.locator('.search-match-current')).toBeVisible();
  await page.keyboard.press('Escape');
  await block.locator('b').click();
  await expect(page.locator('.source-panel')).toContainText('onclick');
  await page.keyboard.press('Escape');
  expect(await current(page)).toBe(text); expect((await sent(page)).filter(m => m.type === 'edit')).toHaveLength(0);
});

test('links complete workspace files and headings, and a copied URL links the selection', async ({ page }) => {
  await open(page, '# 开始 使用\n\n看这里 和 那里\n');
  await select(page, '这里'); await page.keyboard.press('Control+k');
  const url = page.locator('#form-fields input[name="url"]');
  await url.fill('gu'); await expect(page.locator('#link-targets option')).toHaveAttribute('value', 'docs/guide.md');
  await url.fill('#开'); await expect(page.locator('#link-targets option')).toHaveAttribute('value', '#开始-使用');
  await url.fill('#开始-使用'); await page.locator('#form-submit').click();
  await expect.poll(() => current(page)).toContain('看[这里](#开始-使用) 和');
  await select(page, '那里');
  await page.evaluate(() => {
    const data = new DataTransfer(); data.setData('text/plain', 'https://example.org/a_b');
    document.querySelector('.markdown-content')!.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect.poll(() => current(page)).toContain('[那里](https://example.org/a_b)');
});

test('rename asks the host, and refuses while the document is out of date', async ({ page }) => {
  const text = '# Guide\n\n[go](#guide)\n';
  await open(page, text);
  await select(page, 'Guide'); await page.keyboard.press('F2');
  await expect.poll(async () => (await sent(page)).at(-1)).toMatchObject({ type: 'rename', version: 1 });
  const first = (await sent(page)).at(-1) as any;
  expect(text.slice(first.offset - 5, first.offset)).toBe('Guide');
  await send(page, { type: 'rename', id: first.id, name: 'Guide' });
  await page.locator('#form-fields input').fill('Manual'); await page.locator('#form-submit').click();
  await expect.poll(async () => (await sent(page)).at(-1)).toMatchObject({ type: 'rename', name: 'Manual', offset: first.offset });
  await send(page, { type: 'rename', id: ((await sent(page)).at(-1) as any).id, error: '文档已变化，请重试。' });
  await expect(page.locator('#notice')).toHaveText('文档已变化，请重试。');
  await select(page, 'go'); await page.keyboard.press('F2');
  await expect.poll(async () => (await sent(page)).at(-1)).toMatchObject({ type: 'rename', offset: text.indexOf('#guide') });
});

test('a new item under a finished task starts unchecked, and Chinese bold stays readable', async ({ page }) => {
  await open(page, '- [x] done\n\n注意：请先保存。\n');
  await page.locator('li p').click(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('next');
  await expect.poll(() => current(page)).toBe('- [x] done\n- [ ] next\n\n注意：请先保存。\n');
  await select(page, '注意：'); await page.keyboard.press('Control+b');
  await expect.poll(() => current(page)).toContain('**注意**：请先保存。');
  await page.keyboard.press('Control+b');
  await expect.poll(() => current(page)).toBe('- [x] done\n- [ ] next\n\n注意：请先保存。\n');
});
