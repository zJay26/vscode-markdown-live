import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Command, type Transaction } from '@milkdown/kit/prose/state';
import type { Node as PMNode } from '@milkdown/kit/prose/model';
import { liftListItem, sinkListItem, splitListItem } from '@milkdown/kit/prose/schema-list';
import { lift, setBlockType, splitBlock, toggleMark } from '@milkdown/kit/prose/commands';
import { addColumnAfter, addRowAfter, deleteColumn, deleteRow, moveTableRow } from 'prosemirror-tables';
import { SourceDocument } from '../src/core/markdown';
import { fromSource, schema, toAst } from '../src/core/schema';
import { diffSequences, mergeText } from '../src/shared/diff';

const item = schema.nodes.list_item;
function unique(tr: Transaction) {
  const seen = new Set<string>();
  tr.doc.descendants((n, pos) => {
    if (!n.attrs.sid) return;
    if (seen.has(n.attrs.sid)) tr.setNodeMarkup(pos, undefined, { ...n.attrs, sid: null }); else seen.add(n.attrs.sid);
  });
  return tr;
}
/** Select `target` (or put the caret behind it), run commands, return the source. */
function edit(text: string, target: string, commands: Command[], type = '', caret = true) {
  const source = new SourceDocument(text), doc = fromSource(source);
  let from = -1;
  doc.descendants((n, p) => { if (from < 0 && n.isText && n.text!.includes(target)) from = p + n.text!.indexOf(target); });
  const to = from + target.length;
  let state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, caret ? to : from, to) });
  for (const command of commands) expect(command(state, tr => { state = state.apply(unique(tr)); })).toBe(true);
  if (type) state = state.apply(state.tr.insertText(type));
  return source.serialize(toAst(state.doc));
}
const newItem = splitListItem(item);

describe('structural edits keep the spelling of the source', () => {
  for (const [name, text, target, command, type, wanted] of [
    ['bullet and its padding', '*   one\n*   two\n', 'one', newItem, 'new', '*   one\n*   new\n*   two\n'],
    ['nested indentation', '+ one\n    + deep\n+ two\n', 'deep', newItem, 'new', '+ one\n    + deep\n    + new\n+ two\n'],
    ['sequential numbers', '1. a\n2. b\n3. c\n', 'a', newItem, 'new', '1. a\n2. new\n3. b\n4. c\n'],
    ['repeated numbers', '1. a\n1. b\n', 'a', newItem, 'new', '1. a\n1. new\n1. b\n'],
    ['parenthesis numbers', '1) a\n2) b\n', 'b', newItem, 'new', '1) a\n2) b\n3) new\n'],
    ['wider numbers move their content', '8. a\n9. b\n\n   more\n', 'a', newItem, 'new', '8. a\n9. new\n10. b\n\n    more\n'],
    ['loose lists', '- a\n\n- b\n', 'a', newItem, 'new', '- a\n\n- new\n\n- b\n'],
    ['quoted lists', '> * a\n> * b\n', 'a', newItem, 'new', '> * a\n> * new\n> * b\n'],
    ['CRLF', '* a\r\n* b\r\n', 'a', newItem, 'new', '* a\r\n* new\r\n* b\r\n'],
    ['inline markers', 'aa __b__ mid _c_ snake_case\n', 'mid', splitBlock, 'new', 'aa __b__ mid\n\nnew _c_ snake_case\n'],
    ['hard breaks', 'one __x__  \ntwo\n', 'one', splitBlock, '', 'one\n\n__x__  \ntwo\n'],
    ['aligned tables', '| 名称 | v   |\n| :--- | --: |\n| 甲   | 1   |\n', '甲', addRowAfter, '', '| 名称 | v   |\n| :--- | --: |\n| 甲   | 1   |\n|      |     |\n'],
    ['tables without outer pipes', 'a | b\n--|--\n1 | 2\n', '1', addColumnAfter, '', undefined],
  ] as [string, string, string, Command, string, string | undefined][]) it(name, () => {
    const out = edit(text, target, [command], type);
    if (wanted !== undefined) expect(out).toBe(wanted);
    else { expect(out).toContain('a |'); expect(out).toContain('--|'); }
  });
  it('writes new blocks in the style of the document', () => {
    const source = new SourceDocument('__a__\n\n~~~js\n1\n~~~\n\n* x\n\n---\n\nend\n'), doc = fromSource(source);
    const tr = EditorState.create({ schema, doc }).tr.insert(doc.content.size, [
      schema.nodes.horizontal_rule.create(), schema.nodes.code_block.create({ language: 'ts' }, schema.text('y')),
      schema.nodes.paragraph.create(null, schema.text('bold', [schema.marks.strong.create()])),
    ]);
    expect(source.serialize(toAst(tr.doc))).toBe('__a__\n\n~~~js\n1\n~~~\n\n* x\n\n---\n\nend\n\n---\n\n~~~ts\ny\n~~~\n\n__bold__\n');
  });
  it('never opens front matter with a new divider at the top', () => {
    const source = new SourceDocument('a\n\n---\n\nb\n'), doc = fromSource(source);
    expect(source.serialize(toAst(EditorState.create({ schema, doc }).tr.insert(0, schema.nodes.horizontal_rule.create()).doc))).toBe('***\n\na\n\n---\n\nb\n');
  });
  it('removes quote prefixes from a block that leaves the quote', () => {
    expect(edit('> a one\n> two\n>\n> b\n', 'a one', [lift])).toBe('a one\ntwo\n\n> b\n');
  });
  it('separates an empty nested item, which would otherwise underline a heading', () => {
    const out = edit('- a\n- b\n', 'b', [newItem, sinkListItem(item)]);
    expect(fromSource(new SourceDocument(out)).textContent).toBe('ab');
    expect(fromSource(new SourceDocument(out)).firstChild!.type.name).toBe('bullet_list');
    expect(out).not.toMatch(/b\n +-/);
  });
});

describe('text is only escaped where Markdown needs it', () => {
  for (const text of ['snake_case_name', '2 * 3', 'AT&T', 'see [1]', 'a > b', 'x<y', 'http://x.y/a_b_c', 'C:\\dir', 'me@example.org'])
    for (const base of ['', '旧\n']) it(`types ${text} into ${JSON.stringify(base)}`, () => {
      const source = new SourceDocument(base), doc = fromSource(source);
      const state = EditorState.create({ schema, doc });
      expect(source.serialize(toAst(state.tr.insertText(text, 1).doc))).toBe(text + (base || '\n'));
    });
  for (const text of ['*em*', '# head', '1. item', '- item', '$x$ and $y$', '`code`', '[a](b)', '<b>', '&amp;']) it(`keeps ${text} literal`, () => {
    const source = new SourceDocument(''), doc = fromSource(source);
    const out = source.serialize(toAst(EditorState.create({ schema, doc }).tr.insertText(text, 1).doc));
    const again = fromSource(new SourceDocument(out));
    expect(again.textContent).toBe(text); expect(again.firstChild!.childCount).toBe(1);
  });
  it('does not write entities for a space or line break at the end of a block', () => {
    const source = new SourceDocument('hello\n\n- one\n'), doc = fromSource(source), state = EditorState.create({ schema, doc });
    expect(source.serialize(toAst(state.tr.insertText(' ', 6).doc)).replace('hello \n', 'hello\n')).toBe('hello\n\n- one\n');
    expect(source.serialize(toAst(state.tr.insert(6, schema.nodes.hard_break.create()).doc))).toBe('hello\n\n- one\n');
    const fresh = new SourceDocument('');
    expect(fresh.serialize(toAst(EditorState.create({ schema, doc: fromSource(fresh) }).tr.insertText('a ', 1).doc))).toBe('a\n');
  });
  it('does not turn a bracket into a reference that exists elsewhere', () => {
    const source = new SourceDocument('x\n\n[1]: https://a.b\n'), doc = fromSource(source);
    const out = source.serialize(toAst(EditorState.create({ schema, doc }).tr.replaceWith(1, 2, schema.text('[1]')).doc));
    expect(fromSource(new SourceDocument(out)).firstChild!.textContent).toBe('[1]');
  });
});

describe('Chinese punctuation at the edge of a mark', () => {
  const bold = toggleMark(schema.marks.strong);
  for (const [text, target, wanted] of [
    ['注意：请先保存。\n', '注意：', '**注意**：请先保存。\n'],
    ['见（附录）说明\n', '（附录）', '见（**附录**）说明\n'],
    ['他说“你好”就走\n', '“你好”', '他说“**你好**”就走\n'],
    ['真的！！是吗\n', '真的！！', '**真的**！！是吗\n'],
    ['结束。\n', '结束。', '**结束。**\n'],
    ['先， 后\n', '先，', '**先，** 后\n'],
  ]) it(`${target} in ${text.trim()}`, () => {
    const out = edit(text, target, [bold], '', false);
    expect(out).toBe(wanted); expect(out).not.toContain('&#x');
  });
});

describe('random edits', () => {
  const blocks = ['# 标题 one\n', '段落 __粗体__ 与 _斜体_，snake_case 和 `a_b`。\n', '* a\n* b\n    * c\n    * d\n* e\n', '1) x\n2) y\n   more y\n3) z\n', '1. p\n1. q\n', '- [ ] todo\n- [x] done\n',
    '+ l1\n\n+ l2\n\n  para\n', '> quote a\n> quote b\n>\n> - q1\n> - q2\n', '| 名称 | v   |\n| :--- | --: |\n| 甲   | 1   |\n| b    | 22  |\n', '~~~js\nlet a;\n~~~\n', '9. nine\n10. ten\n\n    inner\n', 'see https://a.com/x_y & AT&T\n'];
  const commands: Command[] = [newItem, liftListItem(item), sinkListItem(item), toggleMark(schema.marks.strong), toggleMark(schema.marks.em), setBlockType(schema.nodes.heading, { level: 2 }),
    addRowAfter, addColumnAfter, deleteRow, deleteColumn, moveTableRow({ from: 1, to: 2 }), lift, (state, dispatch) => { dispatch?.(state.tr.insertText('字 a_b')); return true; }];
  let seed = 1;
  const random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const words = (doc: PMNode) => { const result: string[] = []; doc.descendants(n => { if (n.isTextblock) { const text = n.textContent.replace(/\s+/g, ' ').trim(); if (text) result.push(n.type.name + ' ' + text); return false; } }); return result; };
  it('read back as the same text blocks', () => {
    let changed = 0;
    for (let round = 0; round < 1500; round++) {
      const text = Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(blocks)).join('\n');
      const source = new SourceDocument(text);
      let state = EditorState.create({ schema, doc: fromSource(source) });
      const command = pick(commands), at = Math.floor(random() * state.doc.content.size);
      state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(at))));
      const { $from } = state.selection;
      if (random() < .5 && $from.parent.isTextblock) state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, $from.start(), $from.end())));
      if (!command(state, tr => { state = state.apply(unique(tr)); })) continue;
      changed++;
      const out = source.serialize(toAst(state.doc));
      // GitHub reads `[ ]` as a checkbox only when text follows it.
      if (/\[[ x]\] *(?:\n|$)/.test(out)) continue;
      expect(words(fromSource(new SourceDocument(out))), JSON.stringify({ text, out })).toEqual(words(state.doc));
    }
    expect(changed).toBeGreaterThan(600);
  });
});

describe('sequence diff', () => {
  it('reproduces the target, whatever the inputs', () => {
    let seed = 3; const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 400; i++) {
      const make = () => Array.from({ length: random(14) }, () => 'abc'[random(3)]);
      const a = make(), b = make(), hunks = diffSequences(a, b)!;
      let out: string[] = [], cursor = 0, last = -1;
      for (const h of hunks) { expect(h.aFrom).toBeGreaterThan(last); out.push(...a.slice(cursor, h.aFrom), ...b.slice(h.bFrom, h.bTo)); cursor = h.aTo; last = h.aTo; }
      expect([...out, ...a.slice(cursor)]).toEqual(b);
    }
  });
  it('gives up on unrelated inputs beyond its budget', () => {
    expect(diffSequences(Array.from({ length: 50 }, (_, i) => 'a' + i), Array.from({ length: 50 }, (_, i) => 'b' + i), 20)).toBeUndefined();
  });
  it('replays an edit on differently spelled source', () => {
    expect(mergeText('**b** and *c*', '__b__ and _c_', '**b** or *c*!')).toBe('__b__ or _c_!');
    expect(mergeText('## A', '## A ##', '## A **b**', true)).toBe('## A **b** ##');
  });
});
