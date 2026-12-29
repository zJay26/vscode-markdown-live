import { describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { MarkdownLiveProvider } from '../src/extension';
import { applyEdits, type Edit, type HostMessage } from '../src/shared/protocol';

// Keep the hot-path assertion independent of Electron timings. An actual
// TextDocument and native undo/redo are exercised in tests/host/suite.ts.
const api = vi.hoisted(() => {
  const noop = () => ({ dispose() {} });
  return {
    env: { language: 'en' },
    workspace: {
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }), isTrusted: true,
      onDidChangeTextDocument: vi.fn(noop), onDidSaveTextDocument: noop,
      onDidGrantWorkspaceTrust: noop, onDidChangeConfiguration: noop,
      applyEdit: vi.fn()
    },
    Position: class { constructor(public line: number, public character: number) {} },
    Range: class { constructor(public start: number, public end: number) {} },
    WorkspaceEdit: class {
      edits: Edit[] = [];
      replace(_: unknown, range: { start: number; end: number }, text: string) {
        this.edits.push({ from: range.start, to: range.end, text });
      }
    }
  };
});
vi.mock('vscode', () => api);

function fixture(text: string) {
  const document = {
    uri: { toString: () => 'file:///fixture.md' }, lineCount: 1, version: 1, isDirty: false,
    getText: vi.fn(() => text), positionAt: (n: number) => n, offsetAt: (n: unknown) => typeof n === 'number' ? n : text.length
  };
  const messages: HostMessage[] = [];
  const panel = { webview: { postMessage: (m: HostMessage) => messages.push(m) } } as unknown as vscode.WebviewPanel;
  const provider = new MarkdownLiveProvider({} as vscode.ExtensionContext);
  const session = provider.sessionFor(document as unknown as vscode.TextDocument);
  session.panels.add(panel);
  const notify = (api.workspace.onDidChangeTextDocument.mock.calls.at(-1) as unknown as [(e: unknown) => void])[0];
  function change(edits: Edit[]) {
    text = applyEdits(text, edits);
    document.version++;
    document.isDirty = true;
    notify({ document, contentChanges: edits.map(e => ({ rangeOffset: e.from, rangeLength: e.to - e.from, text: e.text })) });
  }
  api.workspace.applyEdit.mockImplementation(async ({ edits }: { edits: Edit[] }) => { change(edits); return true; });
  const edit = async (version: number, edits: Edit[]) => {
    await provider.handleMessage(session, panel, { type: 'edit', id: 'x', version, edits });
    return messages.at(-1)!;
  };
  return { document, messages, change, edit, session, panel };
}

describe('host synchronization with a simulated VS Code transport', () => {
  it('acknowledges one character in 1 MiB without reading or sending a full text snapshot', async () => {
    const f = fixture('a'.repeat(1024 * 1024));
    const ack = await f.edit(1, [{ from: 524288, to: 524288, text: 'b' }]);
    expect(ack).toEqual({ type: 'ack', id: 'x', version: 2, dirty: true });
    expect(f.document.getText).not.toHaveBeenCalled();
    expect(JSON.stringify(ack).length).toBeLessThan(1024);
  });
  it('falls back to the host text if the host normalized input or changed the file twice', async () => {
    const f = fixture('abc');
    api.workspace.applyEdit.mockImplementationOnce(async () => {
      f.change([{ from: 1, to: 1, text: 'X' }]);
      f.change([{ from: 0, to: 1, text: 'A' }]);
      return true;
    });
    expect(await f.edit(1, [{ from: 1, to: 1, text: 'X' }])).toEqual({
      type: 'ack', id: 'x', version: 3, dirty: true, text: 'AXbc'
    });
    api.workspace.applyEdit.mockImplementationOnce(async () => {
      f.change([{ from: 4, to: 4, text: '\r\n' }]);
      return true;
    });
    expect(await f.edit(3, [{ from: 4, to: 4, text: '\n' }])).toMatchObject({ type: 'ack', text: 'AXbc\r\n' });
  });
  it('rebases a stale edit onto the surviving duplicate and sends its mapped ranges back', async () => {
    const f = fixture('foo\n\nfoo\n');
    f.session.panels.delete(f.panel);
    f.change([{ from: 0, to: 5, text: '' }]);
    expect(await f.edit(1, [{ from: 0, to: 1, text: 'X' }])).toMatchObject({ type: 'conflict', text: 'foo\n' });
    expect(await f.edit(1, [{ from: 5, to: 6, text: 'X' }])).toMatchObject({
      type: 'ack', text: 'Xoo\n', changes: [[{ from: 0, to: 5, text: '' }]]
    });
  });
});
