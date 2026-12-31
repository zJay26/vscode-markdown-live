import { describe, expect, it } from 'vitest';
import { lineChanges } from '../src/shared/line-changes';
import { localLinks } from '../src/shared/link-scan';
import { headingSlugs } from '../src/shared/slug';
import { isClientMessage } from '../src/shared/client-validation';

describe('uncommitted changes', () => {
  const show = (base: string, text: string) => lineChanges(base, text).map(c => [c.kind, text.slice(c.from, c.to)]);
  it('reports added, modified and deleted lines without blank separators', () => {
    expect(show('a\n\nb\n\nc\n', 'a\n\nnew\n\nb\n\nC\n')).toEqual([['added', 'new'], ['modified', 'C']]);
    expect(show('a\n\nb\n\nc\n', 'a\n\nc\n')).toEqual([['deleted', '']]);
    expect(show('a\n', 'a\n\n\n')).toEqual([]);
  });
  it('ignores line endings and handles empty files', () => {
    expect(show('a\nb\n', 'a\r\nb\r\n')).toEqual([]);
    expect(show('', 'a\n')).toEqual([['added', 'a']]);
    expect(show('a\n', '')).toEqual([['deleted', '']]);
  });
});
describe('local links', () => {
  const targets = (text: string) => localLinks(text).map(l => { expect(text.slice(l.from, l.to).length).toBeGreaterThan(0); return [l.path, l.fragment]; });
  it('finds inline, reference and HTML targets with their fragments', () => {
    expect(targets('[a](./x%20y.md#部分 "t") ![i](<a b.png>) [p](a(1).md)\n\n[ref]: ../z.md\n<img alt="" src="logo.svg">\n')).toEqual([['./x y.md', '部分'], ['a b.png', ''], ['a(1).md', ''], ['../z.md', ''], ['logo.svg', '']]);
    expect(targets('[s](#here) [q](p.png?raw=true)')).toEqual([['', 'here'], ['p.png', '']]);
  });
  it('skips other schemes, code, math, comments, footnotes and templates', () => {
    expect(targets('[a](https://a.b) [m](mailto:x@y) [c](//cdn/x) `[x](y)` $$[x](y)$$ <!-- [x](y) --> [t](${path})\n\n[^1]: note\n\n~~~\n[x](y)\n~~~\n\n\\](no)\n')).toEqual([]);
  });
});
it('heading anchors match GitHub, count duplicates and skip fenced code', () => {
  expect(headingSlugs('# Hello, `World`!\n\n```\n# code\n```\n\n## Hello World\n### 中文 标题 ###\n## a_b *c*\n').map(h => h.slug)).toEqual(['hello-world', 'hello-world-1', '中文-标题', 'a_b-c']);
});
it('validates the new messages', () => {
  for (const good of [{ type: 'openChanges' }, { type: 'setting', name: 'theme', value: 'dark' }, { type: 'setting', name: 'toolbar', value: false }, { type: 'linkTargets', id: '1', query: '' }, { type: 'rename', id: '1', version: 1, offset: 0, name: 'x' }]) expect(isClientMessage(good)).toBe(true);
  for (const bad of [{ type: 'setting', name: 'assetsDirectory', value: '..' }, { type: 'setting', name: 'theme', value: 'blue' }, { type: 'setting', name: 'toolbar', value: 'x' }, { type: 'linkTargets', id: '', query: '' }, { type: 'rename', id: '1', version: 1, offset: -1 }]) expect(isClientMessage(bad)).toBe(false);
});
