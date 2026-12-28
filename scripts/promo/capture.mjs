// Drives the real extension inside a real, isolated VS Code window and photographs
// each state it passes through. Pacing is staged; every state comes from genuine
// clicks and keystrokes, and every edit is checked in the saved .md file.
//   node scripts/promo/capture.mjs --lang zh --format landscape [--only math,file | --resume]
import { expect } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { freemem } from 'node:os';
import path from 'node:path';
import { FORMATS, SCENES, SCRIPT, MATH_CHUNKS } from './storyboard.mjs';
import { openVSCode } from './vscode.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const lang = arg('lang', 'zh'), format = arg('format', 'landscape');
let only = arg('only')?.split(',');
const spec = FORMATS[format], script = SCRIPT[lang], portrait = format === 'portrait', { width: VW, height: VH } = spec.viewport;
for (let i = 0; freemem() < 900 * 2 ** 20; i++) { if (i === 60) throw new Error('Too little free memory to open VS Code safely'); await new Promise(r => setTimeout(r, 3000)); }
const output = path.resolve(`artifacts/promo/work/${lang}-${format}`);
await mkdir(output, { recursive: true });
const sample = (await readFile(`scripts/promo/sample.${lang}.md`, 'utf8')).replace(/\r\n/g, '\n');
if (process.argv.includes('--resume')) { // whatever an interrupted run left out
  const done = await readFile(path.join(output, 'capture.json'), 'utf8').then(JSON.parse, () => ({ scenes: [] }));
  only = ['panes', ...SCENES.map(s => s.id)].filter(id => id === 'panes' ? !done.panes : !done.scenes.some(s => s.id === id && s.canvas));
  if (!only.length) { console.log('Nothing left to record'); process.exit(0); }
}
const want = id => !only || only.includes(id), started = Date.now();

const code = await openVSCode({ id: `${lang}-${format}`, lang, theme: 'light', viewport: spec.viewport, dpr: spec.dpr, files: { [script.name]: sample } });
const { page, cdp } = code, file = path.join(code.folder, script.name), json = path.join(output, 'capture.json');
const recorded = []; let scene, frame, failed = true;
const shoot = () => Promise.race([cdp.send('Page.captureScreenshot', { format: 'png' }), new Promise((_, no) => setTimeout(no, 10000, new Error('Screenshot timed out')))]);
const save = async name => { const shot = await shoot().catch(shoot).catch(shoot); await writeFile(path.join(output, name), Buffer.from(shot.data, 'base64')); };
try {
  const store = async extra => {
    const old = await readFile(json, 'utf8').then(JSON.parse, () => ({ scenes: [] }));
    const scenes = [...old.scenes.filter(o => o.canvas && !recorded.some(n => n.id === o.id)), ...recorded].sort((a, b) => a.start - b.start);
    await writeFile(json, JSON.stringify({ ...old, ...extra, lang, format, viewport: spec.viewport, scenes }, null, 1) + '\n');
  };
  const begin = async id => { if (scene) await store(); scene = { ...SCENES.find(s => s.id === id), states: [], pointer: [], focus: [], events: [] }; recorded.push(scene); console.log(((Date.now() - started) / 1000).toFixed(0) + 's', id); };
  const box = async locator => { const b = await locator.boundingBox(); if (!b) throw new Error(`Missing target in ${scene?.id}`); return b; };
  const mid = b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const snap = async at => { await page.waitForTimeout(50); const name = `${scene.id}-${String(scene.states.length).padStart(3, '0')}.png`; await save(name); scene.states.push({ at: Number(at.toFixed(3)), file: name }); };
  const point = async (at, p, extra = {}) => { await page.mouse.move(p.x, p.y); scene.pointer.push({ at, x: p.x, y: p.y, ...extra }); };
  const press = async (at, p) => { await point(at, p); await page.mouse.click(p.x, p.y); scene.events.push({ at, type: 'click', x: p.x, y: p.y }); await snap(at + .03); };
  // Framing stays pinned to a corner, so VS Code's own chrome is always in shot.
  const focus = (at, width, x = 0, y = 0) => scene.focus.push({ at, x, y, width });
  const type = async (at, value, step) => { for (const ch of value) { if (ch === '\n') await page.keyboard.press('Enter'); else await page.keyboard.insertText(ch); scene.events.push({ at, type: 'key' }); await snap(at); at += step; } return at; };


  if (want('panes')) { // the familiar way: VS Code's own source + preview split
    await code.setTheme('dark');
    await page.locator('.monaco-editor .view-line').first().click(); await page.locator('.editor-actions [aria-label^="Open Preview to the Side"], [aria-label^="Open Preview to the Side"]').first().click();
    const preview = await code.webview('.markdown-body h1'); await page.waitForTimeout(4000);
    await page.mouse.move(VW / 2, VH - 5);
    const groups = page.locator('.editor-group-container'); await expect(groups).toHaveCount(2);
    const rects = {}, row = sample.split('\n').find(l => l.includes(script.cell)).split('|', 2).join('|').trim(), plain = { h1: script.title, p: script.intro, task1: script.task, tr2: script.cell };
    const source = page.locator('.editor-group-container').first();
    for (const [id, value] of Object.entries(plain)) {
      const line = source.locator('.view-line').filter({ hasText: id === 'tr2' ? row : value.slice(0, portrait ? 5 : 8) }).first(), out = preview.getByText(value, { exact: false }).first();
      rects[id] = [await box(line), await box(out)];
    }
    await save('panes.png'); const g = [await box(groups.nth(0)), await box(groups.nth(1))]; await store({ panes: { file: 'panes.png', groups: g, rects } }); console.log('panes');
    await groups.nth(1).locator('.tab').first().click(); await page.keyboard.press('Control+F4'); await expect(groups).toHaveCount(1); await code.setTheme('light'); await page.waitForTimeout(1200);
    await page.locator('.monaco-editor .view-line').first().click(); await page.keyboard.press('Control+Home');
  }
  const icon = page.locator('.editor-actions .action-item').filter({ has: page.locator('[aria-label^="Markdown Live"]') }).first();
  if (want('open')) {
    await begin('open'); const b = await box(icon); await page.mouse.move(VW / 2, VH * .62); await page.waitForTimeout(500);
    const w = portrait ? 540 : 800;
    focus(0, VW); focus(.45, VW); focus(1.15, w, VW, 0); focus(1.75, w, VW, 0); focus(2.45, VW);
    await point(0, { x: VW / 2, y: VH * .62 }); await snap(0);
    await point(1.3, mid(b)); await page.waitForTimeout(150); await page.mouse.click(mid(b).x, mid(b).y); scene.events.push({ at: 1.3, type: 'click', ...mid(b) });
    frame = await code.webview('.markdown-content h1'); await frame.locator('.formula-preview svg').last().waitFor({ timeout: 30000 }); await page.waitForTimeout(700);
    await point(2.6, { x: VW * .6, y: VH * .7 }); await snap(1.5); scene.events.push({ at: 1.5, type: 'pop' }, { at: 2.1, type: 'chip', label: 'Ctrl + Shift + V', until: 3.6 });
    scene.canvas = true;
  } else { await icon.click(); frame = await code.webview('.markdown-content h1'); await frame.locator('.formula-preview svg').last().waitFor({ timeout: 30000 }); }
  // Formulas re-render after a 200 ms typing pause. Screenshots are slower than typing,
  // so hold that one timer until the staged pause is reached.
  await frame.evaluate(() => { const native = window.setTimeout.bind(window), held = []; window.promoHold = false;
    window.setTimeout = (fn, ms, ...rest) => window.promoHold && ms === 200 ? (held.push(fn), -held.length) : native(fn, ms, ...rest);
    window.promoRelease = () => { window.promoHold = false; held.splice(0).slice(-1).forEach(fn => fn()); }; });

  const p = value => frame.locator('.markdown-content p').filter({ hasText: value }).first();
  const status = value => frame.locator('#sync-state').getByText(value, { exact: true }).waitFor();
  const reset = async () => { // fresh copy on disk; VS Code picks it up like any external change
    await page.keyboard.press('Control+s'); await status('已保存'); await writeFile(file, sample);
    await expect(p(script.intro)).toBeVisible(); await expect(frame.locator('.markdown-content strong')).toHaveCount(0); await expect(frame.locator('.markdown-content h2')).toHaveCount(3);
    await expect(frame.locator('.markdown-content td').filter({ hasText: script.cell })).toHaveCount(1); await expect(frame.locator('.formula-preview svg').last()).toBeVisible(); const open = frame.locator('.special-node').getByRole('button', { name: '完成', exact: true });
    for (let i = 0; i < 4 && await open.first().isVisible(); i++) { await open.first().click(); await page.waitForTimeout(150); }
    await expect(open.first()).toBeHidden();
    await p(script.intro).click(); await page.waitForTimeout(400); await frame.locator('#canvas').evaluate(el => { el.scrollTop = 0; });
  };
  const saved = async (...parts) => { await page.keyboard.press('Control+s'); await status('已保存'); const text = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n'); for (const part of parts) if (!text.includes(part)) throw new Error(`${scene.id}: "${part}" missing from the saved file\n${text}`); scene.canvas = true; };
  const scrollTo = async (locator, offset) => { await locator.evaluate((el, offset) => { const c = document.querySelector('#canvas'); c.scrollTop += el.getBoundingClientRect().top - c.getBoundingClientRect().top - offset; }, offset); await page.waitForTimeout(120); };
  const near = portrait ? 610 : 880;

  if (want('write')) {
    await reset(); await begin('write'); const intro = await box(p(script.intro));
    await point(0, { x: VW * .6, y: VH * .7 }); focus(0, VW); focus(.25, VW); focus(1.1, near); await snap(0);
    await press(.6, { x: intro.x + 120, y: intro.y + 14 });
    await page.keyboard.press('End'); await page.keyboard.press('Enter'); scene.events.push({ at: .8, type: 'key' }); await snap(.8);
    await type(1.0, '##', .14); scene.events.push({ at: 1.0, type: 'chip', label: '##  + Space', until: 1.9 });
    await page.keyboard.insertText(' '); scene.events.push({ at: 1.36, type: 'pop' }); await snap(1.36);
    let at = await type(1.55, script.heading, script.typing);
    await page.keyboard.press('Enter'); scene.events.push({ at: at + .08, type: 'key' }); await snap(at + .08);
    at = await type(at + .2, script.sentence, script.typing);
    const target = p(script.sentence), whole = await box(target);
    const sel = await target.evaluate((el, bold) => { const node = el.firstChild, i = node.data.indexOf(bold), r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + bold.length); const b = r.getBoundingClientRect(), o = el.getBoundingClientRect(); return { a: b.left - o.left + .3, b: b.right - o.left - .3, y: b.top - o.top + b.height / 2 }; }, script.bold);
    const a = { x: whole.x + sel.a, y: whole.y + sel.y }, b = { x: whole.x + sel.b, y: a.y };
    await point(at + .3, a); await page.mouse.down();
    for (let i = 1; i <= 4; i++) { await point(at + .3 + i * .07, { x: a.x + (b.x - a.x) * i / 4, y: a.y }, { linear: true }); await snap(at + .3 + i * .07); }
    await page.mouse.up(); await snap(at + .65);
    await expect.poll(() => frame.evaluate(() => getSelection().toString())).toBe(script.bold);
    await press(at + 1.0, mid(await box(frame.locator('#bubble [data-action="bold"]')))); scene.events.push({ at: at + 1.05, type: 'pop' });
    await page.keyboard.press('ArrowRight'); await snap(at + 1.35);
    await saved(`## ${script.heading}\n\n`, `**${script.bold}**`);
  }
  if (want('table')) {
    await reset(); await begin('table');
    const list = frame.locator('li[data-checked]').filter({ hasText: script.task }), cell = frame.locator('.markdown-content td').filter({ hasText: script.cell });
    await scrollTo(p(script.intro), 20); const li = await box(list), td = await box(cell);
    focus(0, VW); focus(1.0, near); await point(0, { x: li.x + 190, y: li.y + 60 }); await snap(0);
    await press(.65, { x: li.x + 9, y: li.y + li.height / 2 }); scene.events.push({ at: .7, type: 'pop' }); await expect(list).toHaveAttribute('data-checked', 'true');
    await press(1.35, { x: td.x + 40, y: td.y + td.height / 2 }); await page.keyboard.press('End'); await page.keyboard.press('Shift+Home'); await snap(1.6);
    const done = await type(1.85, script.cellNew, .13); scene.events.push({ at: done + .1, type: 'pop' });
    await point(done + .7, { x: td.x + 70, y: td.y + 75 }); await snap(done + .7);
    await saved(`- [x] ${script.task}`, `| ${script.cellNew} |`);
  }
  const special = name => frame.locator('.special-node').filter({ has: frame.getByRole('button', { name, exact: true }) });
  if (want('math')) {
    await reset(); await begin('math'); const node = special('编辑公式'); await scrollTo(frame.locator('.markdown-content h2').first(), 24); const b = await box(node);
    focus(0, VW); focus(1.0, near); await point(0, { x: b.x + b.width * .7, y: b.y + 130 }); await snap(0);
    await press(.6, mid(b)); await expect(node.locator('.cm-content')).toBeFocused(); // Ctrl+A would select the whole document here: VS Code runs its own Select All on the webview.
    await page.keyboard.press('Control+Home'); await page.keyboard.press('Control+Shift+End'); await snap(.85);
    await point(1.25, { x: b.x + b.width * .84, y: b.y + b.height + 118 });
    let at = 1.1;
    for (const chunk of MATH_CHUNKS) { await page.keyboard.insertText(chunk); scene.events.push({ at, type: 'key' }, { at: at + .06, type: 'key' }, { at: at + .12, type: 'key' }); await page.waitForTimeout(320); await expect(node.locator('.render-error')).toHaveCount(0); await snap(at); at += .25; }
    scene.events.push({ at: at - .2, type: 'pop' }); await saved(MATH_CHUNKS.join(''));
  }
  if (want('diagram')) {
    await reset(); await begin('diagram'); const node = special('编辑 Mermaid 图表'); await scrollTo(frame.locator('.markdown-content h2').nth(1), 20); const b = await box(node);
    focus(0, VW); focus(1.0, near); await point(0, { x: b.x + b.width * .75, y: b.y + 40 }); await snap(0);
    await press(.6, mid(b)); await expect(node.locator('.cm-content')).toBeFocused(); await page.keyboard.press('Control+End'); await snap(.8);
    await point(1.2, { x: b.x + b.width * .88, y: b.y + b.height + 110 }); await frame.evaluate(() => { window.promoHold = true; });
    const at = await type(1.0, script.diagram, 1.35 / script.diagram.length); await frame.evaluate(() => window.promoRelease());
    await expect(node.locator('.formula-preview svg')).toContainText(script.diagramText); await page.waitForTimeout(250); scene.events.push({ at: at + .2, type: 'pop' }); await snap(at + .2);
    await saved(...script.diagram.trim().split('\n'));
  }
  if (want('source')) {
    await reset(); await begin('source'); const target = p(script.paragraph); await scrollTo(frame.locator('.markdown-content h2').nth(1), 20); const b = await box(target);
    focus(0, VW); focus(1.0, portrait ? 660 : 940); await point(0, { x: b.x + 330, y: b.y - 60 }); await snap(0);
    await press(.5, { x: b.x + 60, y: b.y + b.height / 2 }); await press(.95, mid(await box(frame.locator('#source-handle')))); await expect(frame.locator('.source-panel .cm-content')).toBeFocused();
    await page.keyboard.press('Control+End'); await snap(1.12); await point(1.6, { x: b.x + b.width * .7, y: b.y + 100 });
    const at = await type(1.25, script.source, 1.15 / script.source.length);
    await press(at + .4, mid(await box(frame.locator('.source-panel').getByRole('button', { name: '完成', exact: true })))); scene.events.push({ at: at + .45, type: 'pop' });
    await expect(frame.locator('.markdown-content strong').filter({ hasText: script.sourceBold })).toBeVisible(); await snap(at + .7);
    await saved(script.paragraph + script.source);
  }
  if (want('file')) {
    await reset(); await begin('file'); await frame.locator('[data-action="outline"]').click(); await page.waitForTimeout(400);
    focus(0, VW); await point(0, { x: VW / 2, y: VH / 2 }); await snap(0);
    const canvas = frame.locator('#canvas'); await press(.5, mid(await box(frame.locator('#headings button').filter({ hasText: script.outline }))));
    let to = 0, still = 0; for (let i = 0; i < 60 && still < 4; i++) { await page.waitForTimeout(100); const y = await canvas.evaluate(el => el.scrollTop); still = y === to && y > 0 ? still + 1 : 0; to = y; }
    if (!to) throw new Error('Outline did not navigate');
    scene.states.pop(); // The jump really happened; replay its path at even steps.
    for (let i = 1; i <= 14; i++) { const t = i / 14; await canvas.evaluate((el, y) => { el.style.scrollBehavior = 'auto'; el.scrollTop = y; }, to * t * t * (3 - 2 * t)); await snap(.52 + i * .03); }
    await code.setTheme('dark'); await expect(frame.locator('body')).toHaveClass(/vscode-dark/); await page.waitForTimeout(700); await snap(1.5); scene.wipe = 1.5; scene.events.push({ at: 1.5, type: 'wipe' });
    scene.pointer.push({ at: 1.4, x: VW * .62, y: VH * .6 }); scene.canvas = true;
  }
  await store(); failed = false;
  console.log(recorded.map(s => `${s.id}: ${s.states.length} states, last ${s.states.at(-1).at}s of ${s.end - s.start}s`).join('\n'));
} catch (error) { console.error(error.stack ?? error); await save('failure.png').catch(() => {}); } finally { await code.close(); }
process.exit(failed ? 1 : 0);
