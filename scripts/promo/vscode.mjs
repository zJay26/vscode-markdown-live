// Opens a real, isolated VS Code with the current build of the extension installed.
// Its profile and extensions live under artifacts/promo/work; the daily one is untouched.
import { chromium } from '@playwright/test';
import { createVSIX } from '@vscode/vsce';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';

const executable = process.env.VSCODE_EXECUTABLE || path.join(process.env.LOCALAPPDATA ?? '', 'Programs/Microsoft VS Code/Code.exe');
const work = path.resolve('artifacts/promo/work'), extensions = path.join(work, 'vscode-extensions');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VSCODE_|ELECTRON_)/.test(k)));
const freePort = () => new Promise((resolve, reject) => { const s = createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function installExtension() {
  const manifest = JSON.parse(await readFile('package.json', 'utf8')), target = path.join(extensions, `${manifest.publisher}.${manifest.name}-${manifest.version}`.toLowerCase());
  const stamp = path.join(work, 'vsix.stamp'), built = statSync('dist/webview/main.js').mtimeMs;
  if (existsSync(target) && existsSync(stamp) && Number(await readFile(stamp, 'utf8')) === built) return;
  const packagePath = path.join(work, 'promo.vsix'); await mkdir(extensions, { recursive: true });
  await createVSIX({ packagePath, dependencies: false, rewriteRelativeLinks: true, githubBranch: 'main' });
  const cli = path.join(path.dirname(executable), 'bin', 'code.cmd');
  const r = spawnSync(`"${cli}"`, ['--extensions-dir', `"${extensions}"`, '--user-data-dir', `"${path.join(work, 'vscode-install')}"`, '--install-extension', `"${packagePath}"`, '--force'], { shell: true, env, encoding: 'utf8' });
  if (r.status) throw new Error(r.stdout + r.stderr);
  await writeFile(stamp, String(built));
}
export const settings = theme => ({
  'workbench.colorTheme': theme === 'dark' ? 'Default Dark Modern' : 'Default Light Modern', 'workbench.startupEditor': 'none', 'workbench.tips.enabled': false,
  'window.commandCenter': true, 'window.menuBarVisibility': 'compact', 'window.restoreWindows': 'none', 'window.title': '${activeEditorShort} — Visual Studio Code', 'window.newWindowDimensions': 'default',
  'workbench.layoutControl.enabled': false, 'workbench.secondarySideBar.defaultVisibility': 'hidden', 'chat.commandCenter.enabled': false, 'chat.disableAIFeatures': true,
  'breadcrumbs.enabled': false, 'editor.minimap.enabled': false, 'editor.fontFamily': "'Cascadia Code', 'Noto Sans SC', monospace", 'editor.fontSize': 14, 'editor.lineHeight': 1.65, 'editor.wordWrap': 'on', 'editor.stickyScroll.enabled': false,
  'editor.renderLineHighlight': 'none', 'editor.occurrencesHighlight': 'off', 'editor.unicodeHighlight.ambiguousCharacters': false, 'editor.cursorBlinking': 'solid', 'editor.scrollbar.vertical': 'hidden', 'editor.overviewRulerBorder': false, 'editor.hideCursorInOverviewRuler': true,
  'markdown.preview.fontSize': 15, 'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'extensions.autoUpdate': false, 'extensions.autoCheckUpdates': false, 'extensions.ignoreRecommendations': true, 'git.enabled': false, 'security.workspace.trust.enabled': false, 'files.autoSave': 'off',
  'markdownLive.fontSize': 17, 'markdownLive.contentWidth': 860,
});
export async function openVSCode({ id, lang, theme = 'light', viewport, dpr, files }) {
  await installExtension();
  const folder = path.join(work, 'vscode', id, lang === 'zh' ? '我的笔记' : 'my-notes'), profile = path.join(work, 'vscode', id, 'profile');
  await mkdir(folder, { recursive: true }); await mkdir(path.join(profile, 'User'), { recursive: true });
  for (const [name, text] of Object.entries(files)) await writeFile(path.join(folder, name), text);
  const settingsFile = path.join(profile, 'User', 'settings.json'); await writeFile(settingsFile, JSON.stringify(settings(theme)));
  const port = await freePort();
  const child = spawn(executable, [folder, path.join(folder, Object.keys(files)[0]), `--extensions-dir=${extensions}`, `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--locale=en', `--force-device-scale-factor=${dpr}`, '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-updates', '--disable-gpu', '--disable-crash-reporter', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion', '--new-window'], { env, stdio: 'ignore' });
  let browser; const close = async () => { await browser?.close().catch(() => {}); spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); };
  try {
    for (let i = 0; i < 100 && !browser; i++) { if (child.exitCode !== null) throw new Error(`VS Code exited ${child.exitCode}`); browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => new Promise(r => setTimeout(r, 400))); }
    let page; for (let i = 0; i < 100 && !page; i++) { for (const p of browser.contexts()[0].pages()) if (await p.locator('.monaco-workbench').count().catch(() => 0)) page = p; if (!page) await new Promise(r => setTimeout(r, 300)); }
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: dpr, mobile: false });
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }); // keep the caret while other windows are in front
    await page.locator('.monaco-editor .view-line').first().waitFor({ timeout: 60000 });
    if (await page.locator('.part.sidebar').isVisible()) await page.keyboard.press('Control+b');
    // The title button appears once the extension host has read the manifest.
    await page.locator('[aria-label^="Markdown Live"]').first().waitFor({ timeout: 60000 }); await page.waitForTimeout(800);
    const webview = async selector => { for (let i = 0; i < 100; i++) { for (const f of page.frames()) if (await f.locator(selector).first().isVisible().catch(() => false)) return f; await page.waitForTimeout(200); } throw new Error(`No webview with ${selector}`); };
    return { page, cdp, folder, settingsFile, close, webview, setTheme: async t => { await writeFile(settingsFile, JSON.stringify(settings(t), null, 1)); await page.locator(t === 'dark' ? '.monaco-workbench.vs-dark' : '.monaco-workbench.vs:not(.vs-dark)').waitFor({ timeout: 20000 }); await page.waitForTimeout(700); } };
  } catch (error) { await close(); throw error; }
}
