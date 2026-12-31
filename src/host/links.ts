import * as vscode from 'vscode';
import { posix } from 'node:path';
import { headingSlugs } from '../shared/slug';
import { anchorKey, localLinks } from '../shared/link-scan';
import type { Problem } from '../shared/protocol';

const EXCLUDE = '**/{node_modules,.git,.svn,.hg,dist,out,target}/**';
const LIMIT = 40;
let cache: { folder: string; at: number; files: Thenable<vscode.Uri[]> } | undefined;

function files(folder: vscode.WorkspaceFolder) {
  const key = folder.uri.toString();
  if (!cache || cache.folder !== key || Date.now() - cache.at > 5000)
    cache = { folder: key, at: Date.now(), files: vscode.workspace.findFiles(new vscode.RelativePattern(folder, '**/*'), EXCLUDE, 5000) };
  return cache.files;
}
const encode = (path: string) => path.replace(/[%\s#?()<>]/g, encodeURIComponent).replace(/[()]/g, ch => ch === '(' ? '%28' : '%29');

/** Files relative to the document, or the headings of a file after `#`. */
export async function linkTargets(document: vscode.TextDocument, query: string): Promise<{ path: string; label: string }[]> {
  const folder = vscode.workspace.getWorkspaceFolder(document.uri);
  if (!folder || /^[a-z][\w+.-]*:/i.test(query)) return [];
  const directory = posix.dirname(document.uri.path);
  const hash = query.indexOf('#');
  if (hash > 0) {
    const path = query.slice(0, hash), wanted = query.slice(hash + 1).toLowerCase();
    let decoded: string; try { decoded = decodeURIComponent(path); } catch { return []; }
    const uri = document.uri.with({ path: posix.resolve(directory, decoded) });
    if (!/\.(?:md|markdown|mkd|mdown)$/i.test(uri.path) || vscode.workspace.getWorkspaceFolder(uri) !== folder) return [];
    try {
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
      return headingSlugs(text).filter(h => h.slug.includes(wanted) || h.text.toLowerCase().includes(wanted)).slice(0, LIMIT)
        .map(h => ({ path: `${path}#${h.slug}`, label: h.text }));
    } catch { return []; }
  }
  const wanted = query.replace(/^(?:\.\.?\/)+/, '').toLowerCase();
  const rank = (path: string) => (/\.(?:md|markdown)$/i.test(path) ? 0 : /\.(?:png|jpe?g|gif|svg|webp|avif)$/i.test(path) ? 1 : 2);
  return (await files(folder)).filter(uri => uri.path !== document.uri.path)
    .map(uri => ({ path: posix.relative(directory, uri.path), label: posix.relative(folder.uri.path, uri.path) }))
    .filter(({ path, label }) => path.toLowerCase().includes(wanted) || label.toLowerCase().includes(wanted))
    .sort((a, b) => rank(a.path) - rank(b.path) || a.path.length - b.path.length || a.path.localeCompare(b.path))
    .slice(0, LIMIT).map(({ path, label }) => ({ path: encode(path), label }));
}

const isMarkdown = (path: string) => /\.(?:md|markdown|mkd|mkdn|mdwn|mdown|markdn)$/i.test(path);
function anchors(text: string) {
  const keys = new Set(headingSlugs(text).flatMap(h => [anchorKey(h.slug), anchorKey(h.text)]));
  // Setext headings, `{#id}` attributes and HTML anchors are targets as well.
  for (const m of text.matchAll(/^(.+)\r?\n[ \t]{0,3}(?:=+|-+)[ \t]*$/gm)) keys.add(anchorKey(m[1]));
  for (const m of text.matchAll(/\{#([\w:.-]+)[^}]*\}|\b(?:id|name)=["']([^"']+)["']/g)) keys.add(anchorKey(m[1] ?? m[2]));
  return keys;
}
/**
 * Dead links into the workspace. VS Code's own validation only looks at files
 * in a text editor tab, so it never runs for a document that is open here.
 */
export async function brokenLinks(document: vscode.TextDocument, text: string, english: boolean): Promise<Problem[]> {
  if (document.isUntitled) return [];
  const root = vscode.workspace.getWorkspaceFolder(document.uri)?.uri;
  const checks = new Map<string, Promise<'missing' | 'file' | Set<string>>>();
  const inspect = async (uri: vscode.Uri, needsAnchors: boolean) => {
    try {
      if ((await vscode.workspace.fs.stat(uri)).size > 2 * 1024 * 1024 || !needsAnchors) return 'file' as const;
      return anchors(new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)));
    } catch (error) {
      // Only a definite answer counts. A file system may also refuse to tell.
      return error instanceof vscode.FileSystemError && error.code === 'FileNotFound' ? 'missing' as const : 'file' as const;
    }
  };
  let own: Set<string> | undefined;
  const problems: Problem[] = [];
  for (const { from, to, path, fragment } of localLinks(text).slice(0, 400)) {
    const wanted = anchorKey(fragment), report = (message: string) => problems.push({ from, to, severity: 1, message, source: 'Markdown Live' });
    if (!path) {
      if (wanted && !(own ??= anchors(text)).has(wanted)) report(english ? `No heading “${fragment}” in this document.` : `文档中没有“${fragment}”这个标题。`);
      continue;
    }
    if (path.startsWith('/') && !root) continue;
    const uri = path.startsWith('/') ? vscode.Uri.joinPath(root!, path) : vscode.Uri.joinPath(document.uri, '..', path);
    const needsAnchors = !!wanted && isMarkdown(uri.path), key = `${needsAnchors} ${uri.toString()}`;
    if (!checks.has(key)) checks.set(key, inspect(uri, needsAnchors));
    const found = await checks.get(key)!;
    if (found === 'missing') report(english ? `File not found: ${path}` : `找不到文件：${path}`);
    else if (found instanceof Set && !found.has(wanted)) report(english ? `No heading “${fragment}” in ${path}.` : `${path} 中没有“${fragment}”这个标题。`);
  }
  return problems;
}
