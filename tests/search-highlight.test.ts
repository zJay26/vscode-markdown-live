import { describe, it, expect, vi } from 'vitest';
import { EditorState, PluginKey } from '@milkdown/kit/prose/state';
import { DecorationSet } from '@milkdown/kit/prose/view';
import { schema } from '../src/core/schema';
import { searchDocument } from '../src/core/search';
import { searchHighlight } from '../src/webview/search-highlight';

const options = { caseSensitive: false, wholeWord: false };
function fixture() {
  const paragraph = schema.nodes.paragraph.create(null, schema.text('abc '.repeat(5000)));
  const doc = schema.nodes.doc.create(null, paragraph);
  let state = EditorState.create({ doc });
  let matches = searchDocument(doc, 'abc', options);
  let index = 0;
  const plugin = searchHighlight(new PluginKey('find-test'), () => matches, () => index);
  return {
    show(i: number) {
      index = i;
      return plugin.props.decorations!.call(plugin, state) as DecorationSet;
    },
    query(value: string) { matches = searchDocument(state.doc, value, options); },
    prefix(text: string) {
      state = state.apply(state.tr.insertText(text, 1));
      matches = searchDocument(state.doc, 'abc', options);
    }
  };
}
const current = (set: DecorationSet) => set.find(undefined, undefined, spec => spec.current).map(d => d.from);

describe('bounded search highlights', () => {
  it('updates only the two changed decorations during navigation within a window', () => {
    const f = fixture();
    const create = vi.spyOn(DecorationSet, 'create');
    const remove = vi.spyOn(DecorationSet.prototype, 'remove');
    try {
      const first = f.show(0);
      expect(first.find()).toHaveLength(2000);
      expect(current(first)).toEqual([1]);
      expect(f.show(0)).toBe(first);
      for (const i of [1, 2, 1999, 8, 7, 0]) {
        const set = f.show(i);
        expect(current(set)).toEqual([1 + 4 * i]);
        expect(set.find()).toHaveLength(2000);
        expect(remove.mock.calls.at(-1)?.[0]).toHaveLength(2);
      }
      expect(create).toHaveBeenCalledTimes(1);
      expect(current(f.show(-1))).toEqual([]);
      expect(current(f.show(1))).toEqual([5]);
      const last = f.show(4999);
      expect(current(last)).toEqual([1 + 4 * 4999]);
      expect(last.find()).toHaveLength(2000);
      expect(last.find()[0].from).toBe(1 + 4 * 3000);
      expect(create).toHaveBeenCalledTimes(2);
    } finally { create.mockRestore(); remove.mockRestore(); }
  });

  it('drops stale highlights after query changes, closing Find or editing the document', () => {
    const f = fixture();
    expect(current(f.show(0))).toEqual([1]);
    f.query('bc');
    expect(current(f.show(0))).toEqual([2]);
    f.query('');
    expect(f.show(0)).toBe(DecorationSet.empty);
    f.prefix('prefix ');
    expect(current(f.show(0))).toEqual([8]);
    f.prefix('a');
    expect(current(f.show(0))).toEqual([9]);
  });
});
