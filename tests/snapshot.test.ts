import { describe, it, expect } from 'vitest';
import { EditorState, TextSelection, type Transaction } from '@milkdown/kit/prose/state';
import { inputRules } from '@milkdown/kit/prose/inputrules';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { Node as PMNode } from '@milkdown/kit/prose/model';
import { SourceDocument } from '../src/core/markdown';
import { fromSource, schema, toAst } from '../src/core/schema';
import { trackEdit, snapshotFor, snapshotEdits, pmToSource, sourceToPm, isPlainTextEdit } from '../src/core/snapshot';
import { applyEdits } from '../src/shared/protocol';
import { documentInfo } from '../src/core/document-info';
import { searchDocument } from '../src/core/search';
import { markdownRule, replaceRange, replaceRanges } from '../src/webview/formatting';

const options = { wholeWord: false, caseSensitive: false };
function model(text: string) {
  const source = new SourceDocument(text);
  const doc = fromSource(source);
  const state = EditorState.create({ schema, doc });
  return { source, state, doc };
}

describe('incremental source snapshots', () => {
  it('matches the reference serializer across chunk boundaries, CRLF, edits in the middle and deletes', () => {
    const text = '\uFEFF' + Array.from({ length: 268 }, (_, i) => i % 8 === 0 ? '## 节 ' + i : 'abc def').join('\r\n\r\n') + '\r\n';
    const { source, state: initial } = model(text);
    let state = initial;
    const old = snapshotFor(source, state.doc);
    const positions = [0, 267, 127, 128, 129, 255, 256, 257, 32, 229, 101, 54];
    for (let i = 0; i < 60; i++) {
      const block = positions[i % positions.length];
      const pos = state.doc.resolve(0).posAtIndex(block) + 2;
      const prev = snapshotFor(source, state.doc);
      documentInfo(state.doc);
      const tr = i % 5 === 4 ? state.tr.delete(pos - 1, pos) : state.tr.insertText(['x','汉字','😀','*'][i % 4], pos);
      expect(isPlainTextEdit(tr)).toBe(true);
      state = state.apply(tr);
      trackEdit(source, tr, state.doc);
      const actual = snapshotFor(source, state.doc);
      const ranges: { from: number; to: number }[] = [];
      expect(actual.text).toBe(source.serialize(toAst(state.doc), ranges));
      expect(actual.ranges).toEqual(ranges);
      expect(applyEdits(prev.text, snapshotEdits(source, state.doc, prev.text))).toBe(actual.text);
      // A fresh root with shared children forces a complete stats pass.
      expect(documentInfo(state.doc)).toEqual(documentInfo(schema.nodes.doc.create(null, state.doc.content)));
    }
    expect(old.text).toBe(text);
    expect(old.ranges.map(r => text.slice(r.from, r.to))).toEqual(text.slice(1, -2).split('\r\n\r\n'));
  });

  it('keeps the exact insertion position in repeated plain text, and falls back on older confirmation', () => {
    const { source, state } = model('aaaa\n\naaaa\n');
    const tr = state.tr.insertText('a', 2);
    trackEdit(source, tr, tr.doc);
    expect(snapshotEdits(source, tr.doc, source.text)).toEqual([{ from: 1, to: 1, text: 'a' }]);
    const stale = 'aaa\n\naaaa\n';
    expect(applyEdits(stale, snapshotEdits(source, tr.doc, stale))).toBe('aaaaa\n\naaaa\n');
  });

  it('preserves the actual deleted paragraph in repeated content', () => {
    for (const index of [0, 1, 2]) {
      const { source, state } = model('foo\n\nfoo\n\nfoo\n');
      const tr = state.tr.delete(index * 5, index * 5 + 5);
      expect(isPlainTextEdit(tr)).toBe(false);
      trackEdit(source, tr, tr.doc);
      const edits = snapshotEdits(source, tr.doc, source.text);
      expect(edits[0].from).toBeLessThanOrEqual(index * 5);
      expect(edits[0].to).toBeGreaterThanOrEqual(index * 5 + 3);
      expect(applyEdits(source.text, edits)).toBe('foo\n\nfoo\n');
    }
  });

  it('does not apply a fast path after a plugin appends extra changes', () => {
    const { source, state } = model('one\n\ntwo\n');
    const tr = state.tr.insertText('z', 1);
    const final = state.apply(tr).tr.insertText('!', 8).doc;
    trackEdit(source, tr, final);
    expect(snapshotFor(source, final).text).toBe(source.serialize(toAst(final)));
  });

  it('updates subsequent hit offsets and safely invalidates query and options caches', () => {
    const { doc, state } = model('Cat concatenate\n\ncat CAT\n');
    expect(searchDocument(doc, 'cat', options)).toHaveLength(4);
    const edited = state.tr.insertText('XYZ', 1).doc;
    const hits = searchDocument(edited, 'cat', options);
    expect(hits.at(-1)!.from).toBe(searchDocument(doc, 'cat', options).at(-1)!.from + 3);
    expect(searchDocument(edited, 'cat', { ...options, wholeWord: true })).toHaveLength(2);
    expect(searchDocument(edited, 'CAT', { ...options, caseSensitive: true })).toHaveLength(1);
    expect(searchDocument(edited, 'CA', { ...options, caseSensitive: true })).toHaveLength(1);
  });
});

describe('source and rendered caret correspondence', () => {
  for (const [kind, text] of [
    ['escaped text', '> first\n> \\* &amp; 测试目标 done\n'],
    ['list', '*   one\n*   two\n    * nested **测试目标**\n'],
    ['table', '| A | B |\n| --- | --- |\n| 测试 | 测试目标 |\n| tail | x |\n'],
    ['link', '打开 [**测试目标**](https://example.org) $x$\n'],
    ['inline code', 'a $x$ and `测试目标` end\n'],
    ['reference link', '请看 [测试目标][ref]\n\n[ref]: https://example.org\n'],
    ['Pandoc', '::: {custom-style="Caption"}\n\nfig. 1 测试目标\n\n:::\n'],
    ['code block', '```ts\nconst text = "测试目标";\n```\n']
  ]) it('finds the same rendered character inside ' + kind + ' before and after a previous edit', () => {
    const input = '\uFEFF# head\r\n\r\n' + text.replaceAll('\n', '\r\n') + '\r\n\r\ntail\r\n';
    const { source, state } = model(input);
    const tr = state.tr.insertText('new', 2);
    trackEdit(source, tr, tr.doc);
    for (const doc of [state.doc, tr.doc]) {
      const snapshot = snapshotFor(source, doc);
      const pm = searchDocument(doc, '测试目标', options)[0].from + 2;
      const src = snapshot.text.indexOf('测试目标') + 2;
      expect(pmToSource(snapshot, pm)).toBe(src);
      expect(sourceToPm(snapshot, src)).toBe(pm);
    }
  });

  it('resolves a changed cell in a table even after edits change its length', () => {
    const { source, state } = model('| A | B |\n| --- | --- |\n| left | right |\n');
    const pm = searchDocument(state.doc, 'right', options)[0].from;
    const tr = state.tr.insertText('more ', pm);
    trackEdit(source, tr, tr.doc);
    const snapshot = snapshotFor(source, tr.doc);
    const src = snapshot.text.indexOf('right') + 1;
    expect(pmToSource(snapshot, pm + 6)).toBe(src);
    expect(sourceToPm(snapshot, src)).toBe(pm + 6);
  });
});

describe('semantic preservation in input rules and replace', () => {
  it('uses actual ProseMirror input rules around a formula, image and link', () => {
    const { source, doc } = model('*结果 $x$ 正确 [链接](./guide.md) ![图](a.png) end\n');
    const plugin = inputRules({ rules: [markdownRule(/(?<!\*)\*([^*]+)\*$/, 'em')] });
    const end = doc.content.size - 1;
    const state = EditorState.create({ doc, plugins: [plugin], selection: TextSelection.create(doc, end) });
    let next = state;
    const view = { state, composing: false, dispatch(tr: Transaction) { next = state.apply(tr); } } as EditorView;
    expect(plugin.props.handleTextInput!.call(plugin, view, end, end, '*', () => state.tr)).toBe(true);
    const result = source.serialize(toAst(next.doc));
    expect(result).not.toContain('\ufffc');
    expect(result).toContain('$x$');
    expect(result).toContain('![图](a.png)');
    expect(result).toContain('[*链接*](./guide.md)');
    expect(result).not.toContain('&#x');
    // Emphasis cannot end in a space. It stays in the text, outside the marks.
    const styled = (doc: PMNode) => { const runs: string[] = []; doc.descendants(n => { if (n.isInline && n.textContent.trim()) runs.push(n.textContent.trim() + n.marks.map(m => m.type.name)); }); return runs; };
    expect(model(result).doc.textContent).toBe(next.doc.textContent);
    expect(styled(model(result).doc)).toEqual(styled(next.doc));
  });

  it('leaves content unchanged or skips it if a replacement crosses mark boundaries', () => {
    const { source, state } = model('请看[文档](./guide.md)\n\n请看文档\n');
    const points = searchDocument(state.doc, '请看文档', options);
    const tr = state.tr;
    expect(replaceRange(tr, points[0].from, points[0].to, '请看文档')).toBe('unchanged');
    expect(replaceRange(tr, points[0].from, points[0].to, '改写')).toBe('unsafe');
    expect(tr.docChanged).toBe(false);
    expect(replaceRanges(tr, points, '改写')).toEqual({ unsafe: 1, changed: 1, unchanged: 0 });
    expect(source.serialize(toAst(tr.doc))).toBe('请看[文档](./guide.md)\n\n改写\n');
  });

  it('coalesces large numbers of replacements without changing link targets', () => {
    // Construct the long run with the schema so this measures replacements,
    // independently of the parser's link label handling.
    const mark = schema.marks.link.create({ href: './cat' });
    const paragraph = schema.nodes.paragraph.create(null, schema.text('cat '.repeat(10000) + 'last', [mark]));
    const doc = schema.nodes.doc.create(null, paragraph);
    const tr = EditorState.create({ doc }).tr;
    const hits = searchDocument(tr.doc, 'cat', options);
    expect(replaceRanges(tr, hits, 'dog')).toEqual({ changed: 10000, unchanged: 0, unsafe: 0 });
    expect(tr.steps).toHaveLength(1);
    expect(tr.doc.textContent).toBe('dog '.repeat(10000) + 'last');
    expect(tr.doc.firstChild?.firstChild?.marks).toEqual([mark]);
    expect(tr.doc.firstChild?.childCount).toBe(1);
  });
});
