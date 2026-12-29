import { describe, expect, it } from 'vitest';
import { applyEdits, rebaseEdits, rebaseThrough, type Edit } from '../src/shared/protocol';
import { VersionHistory } from '../src/shared/version-history';
import { isClientMessage, imageBytes } from '../src/shared/client-validation';

const change = (from: number, to: number, text: string): Edit => ({ from, to, text });
const applyBatches = (text: string, changes: Edit[][]) => changes.reduce(applyEdits, text);

describe('versioned native change ranges', () => {
  for (const paragraphs of [['aaa', 'bbb', 'ccc'], ['foo', 'foo', 'foo']]) {
    for (let removed = 0; removed < paragraphs.length; removed++) {
      for (let edited = 0; edited < paragraphs.length; edited++) {
        it(`${paragraphs.join('/')} remove #${removed + 1}, edit #${edited + 1}`, () => {
          const render = (parts: string[]) => parts.join('\n\n') + '\n';
          const before = render(paragraphs);
          const history = new VersionHistory(9, before.length);
          const remote = [removed === 2 ? change(8, 13, '') : change(5 * removed, 5 * removed + 5, '')];
          const local = [change(edited * 5, edited * 5 + 1, 'X')];
          const after = applyEdits(before, remote);
          history.record(10, after.length, remote);
          const prepared = history.prepare(9, local);
          if (removed === edited) {
            expect(prepared.error).toBe('overlap');
            return;
          }
          const expected = render(paragraphs.map((v, i) => i === edited ? 'X' + v.slice(1) : v).filter((_, i) => i !== removed));
          expect(prepared.error).toBeUndefined();
          expect(applyEdits(after, prepared.edits!)).toBe(expected);
          expect(applyBatches(applyEdits(before, local), prepared.changes!)).toBe(expected);
          expect(rebaseThrough(local, [remote])).toEqual(prepared.edits);
        });
      }
    }
  }

  it('keeps the middle editable when a formatter changes both ends, then inserts a heading', () => {
    const base = 'a\n\nb\n\nc\n', history = new VersionHistory(1, base.length);
    const first = [change(6, 7, 'C'), change(0, 1, 'ABC')], second = [change(0, 0, '# Title\n\n')];
    const afterFirst = applyEdits(base, first), disk = applyEdits(afterFirst, second);
    history.record(2, afterFirst.length, first);
    history.record(3, disk.length, second);
    const local = [change(3, 4, 'B')], result = history.prepare(1, local);
    expect(applyEdits(disk, result.edits!)).toEqual('# Title\n\nABC\n\nB\n\nC\n');
    expect(applyBatches(applyEdits(base, local), result.changes!)).toEqual(applyEdits(disk, result.edits!));
    expect(history.prepare(1, [change(6, 7, 'conflict')]).error).toBe('overlap');
    expect(rebaseThrough(local, [first, second, [change(14, 15, 'moved')]])).toBeNull();
  });
  it('maps large unsorted independent edits in a single sweep with stable result order', () => {
    const n = 10000;
    const remote = Array.from({ length: n }, (_, i) => change(i * 4, i * 4 + 1, 'XY')).reverse();
    const local = Array.from({ length: n }, (_, i) => change(i * 4 + 2, i * 4 + 3, 'Z')).reverse();
    const result = rebaseEdits(local, remote)!;
    expect(result.length).toBe(n);
    expect(result.every((e, index) => e.from === (n - 1 - index) * 5 + 3 && e.to === e.from + 1)).toBe(true);
    expect(rebaseEdits(local, [...remote, change(6, 6, 'conflict')])).toBeNull();
    expect(local.at(-1)!.from).toBe(2);
  });
  it('rejects stale edits on full replacements even when before and after are equal', () => {
    const history = new VersionHistory(3, 5);
    history.record(4, 5, [change(0, 5, 'hello')]);
    expect(history.prepare(3, [change(2, 3, 'x')]).error).toBe('overlap');
  });
  it('admits small edits within version and memory budgets, expires oversized or old ones', () => {
    const history = new VersionHistory(1, 1000000, 300, 2);
    for (let v = 2; v <= 4; v++) history.record(v, 1000000, [change(0, 1, 'x')]);
    expect(history.prepare(1, [change(2, 2, 'ok')]).error).toBe('expired');
    expect(history.prepare(2, [change(2, 2, 'ok')]).edits).toBeDefined();
    history.record(5, 1000100, [change(0, 0, 'x'.repeat(100))]);
    expect(history.prepare(4, [change(2, 2, 'expired')]).error).toBe('expired');
    expect(history.prepare(5, [change(2, 2, 'ok')]).edits).toBeDefined();
  });
  it('ignores dirty-only changes but invalidates broken, skipped or unexplained coordinates', () => {
    const history = new VersionHistory(1, 3);
    history.record(2, 3, [change(0, 1, 'x')]);
    history.record(2, 3, []);
    expect(history.isExact(1, 2, [change(0, 1, 'x')])).toBe(true);
    expect(history.isExact(1, 2, [change(1, 2, 'x')])).toBe(false);
    expect(history.isExact(1, 2, [change(0, 1, 'y')])).toBe(false);
    history.record(3, 5, [change(1, 2, 'x')]);
    expect(history.prepare(2, [change(1, 1, 'y')]).error).toBe('expired');
    history.record(5, 5, [change(0, 1, 'x')]);
    expect(history.prepare(3, [change(1, 1, 'y')]).error).toBe('expired');
    history.record(6, 5, []);
    expect(history.prepare(5, [change(1, 1, 'y')]).error).toBe('expired');
    expect(() => history.prepare(6, [change(5, 6, 'x')])).toThrow();
  });
  it('tracks mixed UTF-16 / CRLF edits across versions without guessing matching paragraphs', () => {
    const before = '甲😀\r\n甲😀\r\n';
    const history = new VersionHistory(7, before.length);
    history.record(8, 5, [change(0, 5, '')]);
    const { edits } = history.prepare(7, [change(6, 8, '🙂')]);
    expect(applyEdits(before.slice(5), edits!)).toBe('甲🙂\r\n');
  });
});

describe('client validation', () => {
  it('rejects invalid edits, unbounded image batches, non-string clipboard data and unknown commands', () => {
    expect(isClientMessage({ type: 'edit', id: 'x', version: 1, edits: [change(2, 2, 'insert')] })).toBe(true);
    for (const message of [
      undefined, null, 'copy', {}, { type: 'execute' }, { type: 'source', offset: -1 },
      { type: 'edit', id: 'x', version: NaN, edits: [change(2, 2, 'insert')] },
      { type: 'edit', id: 'x', version: 1, edits: [change(3, 2, '')] },
      { type: 'edit', id: 'x', version: 1, edits: [null] }, { type: 'undo', id: 5 },
      { type: 'resolveImages', paths: [null] }, { type: 'resolveImages', paths: new Array(1001).fill('x') },
      { type: 'copy', text: 7 }, { type: 'openLink', href: null }, { type: 'image', id: 'x', bytes: {} }
    ]) expect(isClientMessage(message)).toBe(false);
  });
  it('uses native image buffers, supports legacy arrays and rejects invalid bytes before writing', () => {
    const bytes = new Uint8Array([1, 2, 255]);
    expect(imageBytes(bytes.buffer)?.buffer).toBe(bytes.buffer);
    expect(imageBytes([1, 2, 255])).toEqual(bytes);
    for (const invalid of [[], [-1], [256], [1.5], new Array(1), new ArrayBuffer(0), new ArrayBuffer(25 * 1024 * 1024 + 1)]) {
      expect(imageBytes(invalid)).toBeUndefined();
    }
  });
});
