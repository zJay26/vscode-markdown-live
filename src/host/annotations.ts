import * as vscode from 'vscode';
import { lineChanges } from '../shared/line-changes';
import type { ChangeRange, Problem } from '../shared/protocol';
import { brokenLinks } from './links';

// The part of the public API of the built-in Git extension used here.
interface Repository { show(ref: string, path: string): Promise<string>; state: { onDidChange: vscode.Event<void> } }
interface GitApi { getRepository(uri: vscode.Uri): Repository | null; onDidOpenRepository: vscode.Event<Repository> }

const DELAY = 200;
const MAX_LENGTH = 2 * 1024 * 1024;

/** Problems and uncommitted changes of one document, as offsets into its text. */
export class Annotations implements vscode.Disposable {
  private subscriptions: vscode.Disposable[] = [];
  private repositories = new Set<Repository>();
  private base?: string;
  private timer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  private last = '';
  constructor(private document: vscode.TextDocument, private send: (version: number, changes: ChangeRange[], problems: Problem[]) => void,
    /** Undefined switches link checks off. */ private language: () => 'zh' | 'en' | undefined) {
    const key = document.uri.toString();
    this.subscriptions.push(
      vscode.languages.onDidChangeDiagnostics(e => { if (e.uris.some(uri => uri.toString() === key)) this.schedule(); }),
      vscode.workspace.onDidChangeTextDocument(e => { if (e.document === document) this.schedule(); }),
      vscode.workspace.onDidSaveTextDocument(saved => { if (saved === document) void this.readBase(); else this.schedule(); }),
      vscode.workspace.onDidCreateFiles(() => this.schedule()), vscode.workspace.onDidDeleteFiles(() => this.schedule()),
      vscode.workspace.onDidRenameFiles(() => this.schedule()),
    );
    void this.connect();
  }
  dispose() {
    this.disposed = true; clearTimeout(this.timer);
    this.subscriptions.forEach(s => s.dispose());
  }
  /** A new panel needs the current state even though nothing changed. */
  refresh() { this.last = ''; this.schedule(); }
  private schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.publish(), DELAY);
  }
  private async publish() {
    if (this.disposed) return;
    const { document } = this, text = document.getText(), version = document.version, language = this.language();
    const problems: Problem[] = vscode.languages.getDiagnostics(document.uri).slice(0, 500).map(d => ({
      from: document.offsetAt(d.range.start), to: document.offsetAt(d.range.end),
      severity: d.severity, message: d.message, ...(d.source ? { source: d.source } : {}),
    }));
    const known = problems.filter(p => p.source === 'markdown');
    if (language && text.length <= MAX_LENGTH) for (const problem of await brokenLinks(document, text, language === 'en'))
      if (!known.some(p => p.from < problem.to && problem.from < p.to)) problems.push(problem);
    // The edit that got in between has scheduled its own round.
    if (this.disposed || version !== document.version) return;
    const changes = this.base === undefined || text.length > MAX_LENGTH ? [] : lineChanges(this.base, text).slice(0, 300);
    // Every edit moves the version, but most leave an unannotated file as it was.
    const state = JSON.stringify([changes, problems]);
    if (state === '[[],[]]' && this.last === state) return;
    this.last = state;
    this.send(version, changes, problems);
  }
  private async connect() {
    const extension = vscode.extensions.getExtension('vscode.git');
    if (!extension || this.document.uri.scheme !== 'file' && this.document.uri.scheme !== 'vscode-remote') return;
    try {
      const { exports } = extension.isActive ? extension : { exports: await extension.activate() };
      const api: GitApi = exports.getAPI(1);
      if (this.disposed) return;
      const watch = () => {
        const repository = api.getRepository(this.document.uri);
        if (!repository || this.repositories.has(repository)) return;
        this.repositories.add(repository);
        this.subscriptions.push(repository.state.onDidChange(() => void this.readBase(repository)));
        void this.readBase(repository);
      };
      this.subscriptions.push(api.onDidOpenRepository(watch));
      watch();
    } catch { /* Git is disabled or not installed: the document has no markers. */ }
  }
  private async readBase(repository = [...this.repositories].at(-1)) {
    if (!repository || this.disposed) return;
    let base: string | undefined;
    // An empty ref is the index, which VS Code's own gutter compares with.
    try { base = await repository.show('', this.document.uri.fsPath); }
    catch { /* Untracked files have nothing to compare with. */ }
    if (this.disposed || base === this.base) return;
    this.base = base;
    this.schedule();
  }
}
