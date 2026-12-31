import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import type { Edit, HostMessage, Settings, Theme } from './shared/protocol';
import { VersionHistory } from './shared/version-history';
import { imageBytes, isClientMessage, validId } from './shared/client-validation';
import { Annotations } from './host/annotations';
import { linkTargets } from './host/links';

interface Session { document: vscode.TextDocument; panels: Set<vscode.WebviewPanel>; history: VersionHistory; queue: Promise<unknown>; origin?: vscode.WebviewPanel; annotations?: Annotations; readOnly?: boolean }
function lengthOf(document: vscode.TextDocument) {
  return document.offsetAt(new vscode.Position(document.lineCount, 0));
}
function allowedImageRoot(document: vscode.Uri) {
  return vscode.workspace.getWorkspaceFolder(document)?.uri ?? vscode.Uri.joinPath(document, '..');
}
function within(root: vscode.Uri, uri: vscode.Uri) {
  if (uri.scheme !== root.scheme || uri.authority !== root.authority) return false;
  const normalize = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path;
  const relative = posix.relative(normalize(root.path), normalize(uri.path));
  return !!relative && relative !== '..' && !relative.startsWith('../') && !posix.isAbsolute(relative);
}

export class MarkdownLiveProvider implements vscode.CustomTextEditorProvider, vscode.Disposable {
  static readonly viewType = 'markdownLive.editor';
  private sessions = new Map<string, Session>();
  private subscriptions: vscode.Disposable[] = [];
  private active?: { panel: vscode.WebviewPanel; document: vscode.TextDocument };
  constructor(private context: vscode.ExtensionContext) {
    this.subscriptions.push(vscode.workspace.onDidChangeTextDocument(e => {
      const session = this.sessions.get(e.document.uri.toString());
      if (!session || session.document !== e.document) return;
      const base = session.history.version;
      const changes = session.history.record(e.document.version, lengthOf(e.document), e.contentChanges.map(c => ({
        from: c.rangeOffset, to: c.rangeOffset + c.rangeLength, text: c.text
      })));
      for (const panel of session.panels) if (panel !== session.origin) this.sendDocument(panel, e.document, base, changes);
    }), vscode.workspace.onDidSaveTextDocument(document => {
      const session = this.sessions.get(document.uri.toString());
      if (session) for (const panel of session.panels) this.sendDocument(panel, document);
    }), vscode.workspace.onDidGrantWorkspaceTrust(() => {
      for (const s of this.sessions.values()) for (const panel of s.panels) this.sendDocument(panel, s.document);
    }), vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('markdownLive')) for (const session of this.sessions.values()) { session.annotations?.refresh(); for (const p of session.panels) this.sendDocument(p, session.document); }
    }));
  }
  dispose() { this.subscriptions.forEach(d => d.dispose()); for (const s of this.sessions.values()) s.annotations?.dispose(); }
  private settings(uri: vscode.Uri): Settings {
    const config = vscode.workspace.getConfiguration('markdownLive', uri);
    const remote = config.get<string>('remoteImages', 'https');
    const language = config.get<string>('language', 'auto');
    return {
      fontSize: config.get('fontSize', 16), lineHeight: config.get('lineHeight', 1.7), contentWidth: config.get('contentWidth', 900),
      assetsDirectory: config.get('assetsDirectory', 'assets/${documentName}'),
      remoteImages: vscode.workspace.isTrusted && (remote === 'https' || remote === 'ask') ? remote : 'never',
      language: language === 'zh' || (language === 'auto' && /^zh/i.test(vscode.env.language)) ? 'zh' : 'en',
      historyAck: true, focusShortcut: config.get('focusShortcut', false),
      toolbar: config.get('toolbar', false), theme: config.get<Theme>('theme', 'auto'),
      readOnly: this.sessions.get(uri.toString())?.readOnly || vscode.workspace.fs.isWritableFileSystem(uri.scheme) === false
    };
  }
  sessionFor(document: vscode.TextDocument): Session {
    const key = document.uri.toString();
    let s = this.sessions.get(key);
    if (!s || s.document !== document) {
      s = { document, panels: new Set(), history: new VersionHistory(document.version, lengthOf(document)), queue: Promise.resolve() };
      this.sessions.set(key, s);
    }
    return s;
  }
  private post(panel: vscode.WebviewPanel, message: HostMessage) { void panel.webview.postMessage(message); }
  private sendDocument(panel: vscode.WebviewPanel, document: vscode.TextDocument, baseVersion?: number, changes?: Edit[]) {
    this.post(panel, { type: 'document', text: document.getText(), version: document.version,
      settings: this.settings(document.uri), name: posix.basename(document.uri.path), dirty: document.isDirty,
      ...(changes ? { baseVersion, changes: [changes] } : {}) });
  }
  async runAction(action: string) {
    const panel = this.active?.panel;
    if (!panel?.active) return;
    if (action === 'pastePlain' || action === 'pasteTable' || action === 'pasteMarkdown') {
      try {
        const text = await vscode.env.clipboard.readText();
        if (panel.active) this.post(panel, { type: 'command', action, text });
      } catch { this.post(panel, { type: 'notice', message: '无法访问剪贴板，请重试。' }); }
      return;
    }
    this.post(panel, action === 'source' ? { type: 'requestSource' } : { type: 'command', action });
  }
  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel) {
    const key = document.uri.toString();
    const session = this.sessionFor(document);
    session.panels.add(panel);
    session.annotations ??= new Annotations(document, (version, changes, problems) => {
      for (const target of session.panels) this.post(target, { type: 'annotations', version, changes, problems });
    }, () => vscode.workspace.getConfiguration('markdownLive', document.uri).get('checkLinks', true) ? this.settings(document.uri).language : undefined);
    session.readOnly = await isReadOnly(document.uri);
    if (panel.active) this.active = { panel, document };
    panel.webview.options = { enableScripts: true, localResourceRoots: [
      vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview'), allowedImageRoot(document.uri)
    ] };
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview/index.html'));
    const nonce = randomUUID().replace(/-/g, '');
    const base = panel.webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist/webview')).toString();
    panel.webview.html = new TextDecoder().decode(bytes)
      .replaceAll('./assets/', `${base}/assets/`).replaceAll('./main.js', `${base}/main.js`)
      .replace(/<script /g, `<script nonce="${nonce}" `)
      .replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${panel.webview.cspSource} https: data:; script-src 'nonce-${nonce}' ${panel.webview.cspSource}; style-src ${panel.webview.cspSource} 'unsafe-inline'; font-src ${panel.webview.cspSource}; worker-src blob:; connect-src ${panel.webview.cspSource};">`);
    const messageSubscription = panel.webview.onDidReceiveMessage((message: unknown) => {
      session.queue = session.queue.then(() => this.handleMessage(session, panel, message)).catch(error => {
        this.post(panel, { type: 'error', message: String(error?.message ?? error) });
      });
    });
    const viewSubscription = panel.onDidChangeViewState(() => { if (panel.active) this.active = { panel, document }; });
    panel.onDidDispose(() => {
      messageSubscription.dispose(); viewSubscription.dispose(); session.panels.delete(panel);
      if (!session.panels.size) {
        session.annotations?.dispose(); session.annotations = undefined;
        if (this.sessions.get(key) === session) this.sessions.delete(key);
      }
      if (this.active?.panel === panel) this.active = undefined;
    });
  }
  private async source(document: vscode.TextDocument, offset: number) {
    const editor = await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false });
    const p = document.positionAt(offset); editor.selection = new vscode.Selection(p, p); editor.revealRange(new vscode.Range(p, p), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
  private conflict(panel: vscode.WebviewPanel, document: vscode.TextDocument, id: string, reason: string) {
    this.post(panel, { type: 'conflict', id, text: document.getText(), version: document.version, dirty: document.isDirty, reason });
  }
  private async saveDocument(document: vscode.TextDocument): Promise<boolean> {
    const clean = () => !document.isDirty && !document.isUntitled;
    if (clean()) return true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let savedByHost!: (saved: boolean) => void;
    const nativeSave = new Promise<boolean>(resolve => { savedByHost = resolve; });
    const subscription = vscode.workspace.onDidSaveTextDocument(saved => {
      if (saved.uri.toString() === document.uri.toString()) savedByHost(true);
    });
    try {
      const saved = await document.save();
      if (saved || clean()) return true;
      // Native Ctrl+S and the webview request can race. VS Code rejects the
      // duplicate while its original save is still in progress; observe that
      // operation's completion before reporting failure.
      return await Promise.race([nativeSave, new Promise<boolean>(resolve => {
        timeout = setTimeout(() => resolve(clean()), 2000);
      })]);
    } finally { subscription.dispose(); if (timeout) clearTimeout(timeout); }
  }
  async handleMessage(session: Session, panel: vscode.WebviewPanel, message: unknown) {
    const document = session.document;
    if (!isClientMessage(message)) {
      const invalid = message as { type?: string; id?: unknown } | null;
      const error = '编辑器消息无效，请重新操作。';
      if (validId(invalid?.id)) {
        if (invalid.type === 'edit') return this.conflict(panel, document, invalid.id, error);
        if (invalid.type === 'image') return this.post(panel, { type: 'image', id: invalid.id, error });
        if (invalid.type === 'recover') return this.post(panel, { type: 'recovered', id: invalid.id, error });
      }
      return this.post(panel, { type: 'error', message: error });
    }
    switch (message.type) {
      case 'ready': this.sendDocument(panel, document); session.annotations?.refresh(); break;
      case 'source': await this.source(document, message.offset); break;
      case 'setting': {
        const config = vscode.workspace.getConfiguration('markdownLive', document.uri), at = config.inspect(message.name);
        // Change the value where it is already defined, so the click has an effect.
        const target = at?.workspaceFolderValue !== undefined ? vscode.ConfigurationTarget.WorkspaceFolder
          : at?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
        await config.update(message.name, message.value, target);
        break;
      }
      case 'openChanges': {
        try { await vscode.commands.executeCommand('git.openChange', document.uri); }
        catch { this.post(panel, { type: 'notice', message: '无法打开 Git 改动对比。' }); }
        break;
      }
      case 'linkTargets': {
        let items: { path: string; label: string }[] = [];
        try { items = await linkTargets(document, message.query); } catch { /* Suggestions are optional. */ }
        this.post(panel, { type: 'linkTargets', id: message.id, items });
        break;
      }
      case 'rename': {
        const reply = (result: { name?: string; error?: string }) => this.post(panel, { type: 'rename', id: message.id, ...result });
        if (message.version !== document.version) { reply({ error: '文档已变化，请重试。' }); break; }
        const position = document.positionAt(message.offset);
        try {
          if (message.name === undefined) {
            const target = await vscode.commands.executeCommand<{ placeholder: string } | undefined>('vscode.prepareRename', document.uri, position);
            reply(target?.placeholder ? { name: target.placeholder } : { error: '此处没有可重命名的标题或链接。' });
          } else {
            const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>('vscode.executeDocumentRenameProvider', document.uri, position, message.name);
            reply(edit && await vscode.workspace.applyEdit(edit) ? { name: message.name } : { error: 'VS Code 未能完成重命名。' });
          }
        } catch { reply({ error: message.name === undefined ? '此处没有可重命名的标题或链接。' : 'VS Code 未能完成重命名。' }); }
        break;
      }
      case 'save': {
        try {
          const success = await this.saveDocument(document);
          this.post(panel, { type: 'saved', success, dirty: document.isDirty });
        }
        catch { this.post(panel, { type: 'saved', success: false, dirty: document.isDirty }); }
        break;
      }
      case 'copy': {
        try { await vscode.env.clipboard.writeText(message.text); this.post(panel, { type: 'notice', message: '已复制到剪贴板。' }); }
        catch { this.post(panel, { type: 'notice', message: '无法访问剪贴板，请重试。' }); }
        break;
      }
      case 'undo': case 'redo': {
        const before = document.version;
        try {
          if (panel.active) await vscode.commands.executeCommand(message.type);
          else this.post(panel, { type: 'notice', message: '请回到此文档后再撤销或重做。' });
        } finally {
          if (message.id) this.post(panel, { type: 'historyDone', id: message.id, text: document.getText(),
            version: document.version, dirty: document.isDirty, success: document.version !== before });
        }
        break;
      }
      case 'edit': {
        const before = document.version;
        try {
          const prepared = session.history.prepare(message.version, message.edits);
          if (session.history.version !== before || prepared.error === 'expired') {
            this.conflict(panel, document, message.id, '原始版本已过期，请比较后恢复编辑。'); break;
          }
          if (prepared.error === 'overlap') {
            this.conflict(panel, document, message.id, '文件在同一位置发生了其他修改，待提交内容已保留。'); break;
          }
          const { edits, changes } = prepared;
          const workspaceEdit = new vscode.WorkspaceEdit();
          for (const e of edits) {
            const start = document.positionAt(e.from), end = document.positionAt(e.to);
            if (document.offsetAt(start) !== e.from || document.offsetAt(end) !== e.to) throw new Error('无效或重叠的文本修改');
            workspaceEdit.replace(document.uri, new vscode.Range(start, end), e.text);
          }
          session.origin = panel;
          let ok = false;
          try { ok = await vscode.workspace.applyEdit(workspaceEdit); } finally { session.origin = undefined; }
          if (!ok) {
            this.conflict(panel, document, message.id, 'VS Code 未接受修改，内容已保留，可比较并恢复。'); break;
          }
          const exact = session.history.isExact(before, document.version, edits);
          const ack = { type: 'ack' as const, id: message.id, version: document.version, dirty: document.isDirty };
          if (exact && !changes.length) this.post(panel, ack);
          else this.post(panel, { ...ack, text: document.getText(), ...(exact ? { changes } : {}) });
        } catch (error) {
          this.conflict(panel, document, message.id, String(error instanceof Error ? error.message : error));
        }
        break;
      }
      case 'resolveImages': {
        const urls: Record<string, string> = Object.create(null);
        const root = allowedImageRoot(document.uri);
        const policy = this.settings(document.uri).remoteImages;
        const https = policy === 'https' || (policy === 'ask' && message.approved === true);
        for (const path of message.paths) {
          try {
            const uri = this.resource(document.uri, path);
            if (uri.scheme === 'https') urls[path] = https ? uri.toString() : '';
            else urls[path] = within(root, uri) && !['http', 'mailto'].includes(uri.scheme) ? panel.webview.asWebviewUri(uri).toString() : '';
          }
          catch { urls[path] = ''; }
        }
        this.post(panel, { type: 'images', urls }); break;
      }
      case 'image': {
        try {
          if (document.isUntitled) throw new Error('请先保存文档，再插入图片。');
          if (!vscode.workspace.isTrusted) throw new Error('请先信任工作区，再插入图片。');
          const bytes = imageBytes(message.bytes);
          if (!bytes) throw new Error('图片为空、无效或大于 25 MB。');
          const name = posix.basename(document.uri.path).replace(/\.[^.]+$/, '');
          const directory = this.settings(document.uri).assetsDirectory.replaceAll('${documentName}', () => name).replaceAll('\\', '/');
          if (!directory || directory.startsWith('/') || directory.split('/').includes('..') || directory.includes(':')) throw new Error('图片目录必须是文档目录内的相对路径。');
          const ext = /\.(png|jpe?g|gif|webp|svg|avif)$/i.exec(message.name)?.[1]?.toLowerCase();
          if (!ext) throw new Error('支持 PNG、JPEG、GIF、WebP、SVG 和 AVIF 图片。');
          const filename = `${message.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]/gu, '-').slice(0, 50) || 'image'}-${randomUUID().slice(0, 8)}.${ext}`;
          const folder = vscode.Uri.joinPath(document.uri, '..', directory);
          await vscode.workspace.fs.createDirectory(folder);
          await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder, filename), bytes);
          this.post(panel, { type: 'image', id: message.id, path: `${directory}/${filename}`.replace(/[%?#]/g, encodeURIComponent) });
        } catch (error: any) { this.post(panel, { type: 'image', id: message.id, error: error.message }); }
        break;
      }
      case 'openLink': {
        if (!vscode.workspace.isTrusted) {
          this.post(panel, { type: 'notice', message: '请先信任工作区，再打开链接。' }); break;
        }
        const uri = this.resource(document.uri, message.href);
        if (['http', 'https', 'mailto'].includes(uri.scheme)) await vscode.env.openExternal(uri);
        else if (uri.scheme === document.uri.scheme) await vscode.commands.executeCommand('vscode.open', uri);
        break;
      }
      case 'recover': {
        try {
          const draft = await vscode.workspace.openTextDocument({ content: message.text, language: 'markdown' });
          await vscode.commands.executeCommand('vscode.diff', document.uri, draft.uri, this.settings(document.uri).language === 'en' ? 'Markdown Live: Current file ↔ Recovered draft' : 'Markdown Live：当前文件 ↔ 待恢复编辑');
          this.post(panel, { type: 'recovered', id: message.id });
        } catch (error) { this.post(panel, { type: 'recovered', id: message.id, error: `无法打开恢复草稿：${String(error)}` }); }
        break;
      }
    }
  }
  private resource(document: vscode.Uri, path: string) {
    if (/^https?:\/\//i.test(path) || /^mailto:/i.test(path)) return vscode.Uri.parse(path);
    if (/^[a-z][\w+.-]*:/i.test(path)) {
      if (/^[a-z]:[\\/]/i.test(path) && document.scheme === 'file') return vscode.Uri.file(path);
      throw new Error('不支持此链接协议。');
    }
    const hash = path.indexOf('#'); const fragment = hash >= 0 ? path.slice(hash + 1) : '';
    const clean = decodeURIComponent(hash >= 0 ? path.slice(0, hash) : path).replaceAll('\\', '/');
    return (clean.startsWith('/') ? document.with({ path: clean }) : vscode.Uri.joinPath(document, '..', clean)).with({ fragment });
  }
}
/** VS Code reports its own read-only state, but not missing write permission on disk. */
async function isReadOnly(uri: vscode.Uri) {
  try {
    const { permissions } = await vscode.workspace.fs.stat(uri);
    if (permissions && permissions & vscode.FilePermission.Readonly) return true;
  } catch { return false; /* Untitled documents have no file yet. */ }
  if (uri.scheme !== 'file') return false;
  try { await access(uri.fsPath, constants.W_OK); return false; }
  catch (error) { return ['EACCES', 'EPERM', 'EROFS'].includes((error as NodeJS.ErrnoException).code ?? ''); }
}
/** Open Markdown in this editor by default, except on either side of a diff. */
async function toggleDefault() {
  const config = vscode.workspace.getConfiguration('workbench'), viewType = MarkdownLiveProvider.viewType;
  const current = { ...config.inspect<Record<string, string>>('editorAssociations')?.globalValue };
  const patterns = ['*.md', '*.markdown'], diffs = '{git,gitlens,git-graph}:/**/*.{md,markdown}';
  const enabled = patterns.every(pattern => current[pattern] === viewType);
  for (const pattern of patterns) {
    if (enabled) delete current[pattern]; else current[pattern] = viewType;
  }
  if (enabled) { if (current[diffs] === 'default') delete current[diffs]; } else current[diffs] ??= 'default';
  await config.update('editorAssociations', current, vscode.ConfigurationTarget.Global);
  const zh = /^zh/i.test(vscode.env.language);
  void vscode.window.showInformationMessage(enabled
    ? zh ? '已恢复 Markdown 的默认打开方式。' : 'Markdown files open in the default editor again.'
    : zh ? 'Markdown 文件将默认用 Markdown Live 打开。再次执行此命令可恢复。' : 'Markdown files now open in Markdown Live. Run this command again to undo.');
}
export function activate(context: vscode.ExtensionContext) {
  const provider = new MarkdownLiveProvider(context);
  context.subscriptions.push(provider, vscode.window.registerCustomEditorProvider(MarkdownLiveProvider.viewType, provider, { supportsMultipleEditorsPerDocument: true, webviewOptions: { retainContextWhenHidden: true } }),
    vscode.commands.registerCommand('markdownLive.open', async (uri?: vscode.Uri) => {
      uri ??= vscode.window.activeTextEditor?.document.uri;
      if (!uri) { const d = await vscode.workspace.openTextDocument({ language: 'markdown', content: '' }); await vscode.window.showTextDocument(d); if (!(await d.save())) return; uri = vscode.window.activeTextEditor?.document.uri; }
      if (uri) await vscode.commands.executeCommand('vscode.openWith', uri, MarkdownLiveProvider.viewType);
    }), vscode.commands.registerCommand('markdownLive.setDefault', toggleDefault),
    ...['source', 'outline', 'focus', 'find', 'sourceBlock', 'copyMarkdown', 'pasteMarkdown', 'pastePlain', 'pasteTable', 'insert', 'toolbar', 'theme', 'readOnly', 'rename', 'nextProblem']
      .map(action => vscode.commands.registerCommand(`markdownLive.${action}`, () => provider.runAction(action))));
  return provider;
}
