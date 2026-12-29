import type { Node as PMNode } from '@milkdown/kit/prose/model';
import type { Transaction } from '@milkdown/kit/prose/state';
import { ReplaceStep } from '@milkdown/kit/prose/transform';
import { type Edit, minimalEdit } from '../shared/protocol';
import { SourceDocument, parse, type Ast } from './markdown';
import { toAst } from './schema';
import { trackTextMetrics } from './document-info';

type Range = { from: number; to: number };
type Chunk = { shift: number; ranges: Range[] };
const SIZE = 128;
const shifted = (r: Range, delta: number) => delta ? { from: r.from + delta, to: r.to + delta } : r;

/** Copy only the affected chunk. Whole trailing chunks share their ranges. */
function chunks(ranges: Range[]): Chunk[] {
  const result: Chunk[] = [];
  for (let i = 0; i < ranges.length; i += SIZE) result.push({ shift: 0, ranges: ranges.slice(i, i + SIZE) });
  return result;
}
function resize(rows: Chunk[], index: number, delta: number) {
  if (!delta) return rows;
  const changed = Math.floor(index / SIZE), at = index % SIZE;
  return rows.map((chunk, i) => {
    if (i < changed) return chunk;
    if (i > changed) return { shift: chunk.shift + delta, ranges: chunk.ranges };
    const ranges = chunk.ranges.slice();
    ranges[at] = { from: ranges[at].from, to: ranges[at].to + delta };
    for (let j = at + 1; j < ranges.length; j++) ranges[j] = shifted(ranges[j], delta);
    return { shift: chunk.shift, ranges };
  });
}

export class Snapshot {
  private all?: Range[];
  constructor(
    readonly source: SourceDocument, readonly doc: PMNode, readonly text: string,
    readonly rows: Chunk[], readonly delta?: { base: string; edits: Edit[] },
  ) {}
  range(index: number): Range {
    const row = this.rows[Math.floor(index / SIZE)];
    return shifted(row.ranges[index % SIZE], row.shift);
  }
  get ranges() {
    return this.all ??= this.rows.flatMap(c => c.ranges.map(r => shifted(r, c.shift)));
  }
}
const snapshots = new WeakMap<PMNode, Snapshot>();
export function snapshotFor(source: SourceDocument, doc: PMNode): Snapshot {
  const old = snapshots.get(doc);
  if (old?.source === source) return old;
  const ranges: Range[] = [];
  const text = source.serialize(toAst(doc), ranges);
  const next = new Snapshot(source, doc, text, chunks(ranges));
  snapshots.set(doc, next);
  return next;
}

/** No structures are introduced, so this cannot duplicate a source id. */
export function isPlainTextEdit(tr: Transaction) {
  const step = tr.steps[0];
  if (tr.steps.length !== 1 || !(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd) return false;
  const $from = tr.before.resolve(step.from);
  if (!$from.parent.isTextblock || !$from.sameParent(tr.before.resolve(step.to))) return false;
  return step.slice.content.childCount === 0 || (step.slice.content.childCount === 1 && step.slice.content.firstChild!.isText);
}

/** Reuse the exact renderer for the touched top-level block. Its neighbours,
 * separators and ids remain identical. Structural edits use the full renderer.
 */
export function trackEdit(source: SourceDocument, tr: Transaction, doc: PMNode) {
  if (doc !== tr.doc || !tr.docChanged) return;
  if (!isPlainTextEdit(tr)) {
    trackStructuralEdit(source, tr);
    return;
  }
  const step = tr.steps[0] as ReplaceStep;
  const $from = tr.before.resolve(step.from), index = $from.index(0);
  const before = tr.before.child(index), after = doc.child(index);
  if (!before.sameMarkup(after) || !source.ast.children?.length) return;
  trackTextMetrics(tr.before, doc, $from, step.slice.size - (step.to - step.from));
  const prev = snapshotFor(source, tr.before);
  const range = prev.range(index), old = prev.text.slice(range.from, range.to);
  const value = source.render(toAst(after));
  const text = prev.text.slice(0, range.from) + value + prev.text.slice(range.to);
  let edits: Edit[];
  // Retain the user's actual keystroke offset even inside repeated characters.
  // Do not assume Markdown and PM offsets agree in escaped / marked text.
  if ($from.depth === 1 && before.type.name === 'paragraph' && before.content.size === old.length &&
      before.textContent === old && after.textContent === value && after.content.size === value.length &&
      !/[\r\n\uD800-\uDFFF]/.test(old + value)) {
    const left = $from.parentOffset, right = left + step.to - step.from;
    edits = old === value ? [] : [{
      from: range.from + left, to: range.from + right, text: value.slice(left, left + step.slice.size)
    }];
  } else {
    edits = minimalEdit(old, value).map(e => ({ from: range.from + e.from, to: range.from + e.to, text: e.text }));
  }
  snapshots.set(doc, new Snapshot(source, doc, text, resize(prev.rows, index, value.length - old.length), { base: prev.text, edits }));
}

// Keep the suffix anchored to unchanged node identities, e.g. when deleting
// the first of two identical paragraphs. A whole-string prefix scan alone
// would incorrectly attribute the deletion to the final paragraph.
function trackStructuralEdit(source: SourceDocument, tr: Transaction) {
  if (tr.before.childCount === tr.doc.childCount) return;
  const prev = snapshotFor(source, tr.before), next = snapshotFor(source, tr.doc);
  let a = tr.before.childCount, b = tr.doc.childCount;
  while (a && b && tr.before.child(a - 1) === tr.doc.child(b - 1)) { a--; b--; }
  if (a === tr.before.childCount) return;
  const oldEnd = prev.range(a).from, newEnd = next.range(b).from;
  if (prev.text.slice(oldEnd) !== next.text.slice(newEnd)) return;
  const edits = minimalEdit(prev.text.slice(0, oldEnd), next.text.slice(0, newEnd));
  snapshots.set(tr.doc, new Snapshot(source, tr.doc, next.text, next.rows, { base: prev.text, edits }));
}

export function snapshotEdits(source: SourceDocument, doc: PMNode, confirmed: string) {
  const current = snapshotFor(source, doc);
  if (current.delta?.base === confirmed) return current.delta.edits;
  return minimalEdit(confirmed, current.text);
}

/** Mapping is built only for the requested block, on entering / leaving
 * source view. Delimiters and link destinations snap to nearby rendered text. */
interface Span { pm: number; src: number; length: number }
function spansFor(snapshot: Snapshot, index: number) {
  const block = snapshot.doc.child(index), start = snapshot.doc.resolve(0).posAtIndex(index, 0);
  const range = snapshot.range(index), raw = snapshot.text.slice(range.from, range.to);
  const original = snapshot.source.originals.get(block.attrs.sid);
  const same = original && snapshot.source.raw(original) === raw;
  const ast = same ? original : parse(raw).children?.[0];
  const offset = range.from - (same ? original.position!.start.offset : 0);
  const spans: Span[] = [];
  function add(pm: number, src: number, length = 0) { spans.push({ pm, src, length }); }
  function leaf(node: Ast, pm: number) {
    const from = offset + node.position!.start.offset, to = offset + node.position!.end.offset;
    if (node.children) {
      for (const child of node.children) pm = leaf(child, pm);
      return pm;
    }
    if (node.type !== 'text' && node.type !== 'inlineCode' && node.type !== 'code') {
      add(pm, from); add(pm + 1, to);
      return pm + 1;
    }
    const value = node.value ?? '', source = snapshot.text;
    let pos = from;
    if (node.type === 'code') {
      const head = source.slice(from, to).match(/^([~`])\1{2,}[^\n]*\n/);
      if (head) pos += head[0].length;
    } else if (node.type === 'inlineCode') {
      pos += /^`+/.exec(source.slice(from, to))?.[0].length ?? 0;
      if (source[pos] === ' ' && value.trim() && source.slice(pos, to).startsWith(' ' + value + ' ')) pos++;
    }
    if (!value.length) add(pm, pos);
    // Plain text runs dominate. Escapes, entities and line prefixes split
    // runs without shifting the mapping for the rest of a cell or paragraph.
    let j = 0;
    while (j < value.length && pos < to) {
      const entity = source[pos] === '&' && node.type === 'text'
        ? /^&(?:#(?:x[\da-f]+|\d+)|[a-z][a-z0-9]+);/i.exec(source.slice(pos, Math.min(to, pos + 40))) : null;
      if (entity && !value.startsWith(entity[0], j)) {
        add(pm + j, pos);
        pos += entity[0].length;
        j += (value.codePointAt(j) ?? 0) > 0xffff ? 2 : 1;
        add(pm + j, pos);
        continue;
      }
      if (source[pos] === '\\' && source[pos + 1] === value[j] && (node.type === 'text' || value[j] === '|')) pos++;
      if (source[pos] !== value[j]) { pos++; continue; }
      const begin = j;
      do { pos++; j++; } while (j < value.length && pos < to && source[pos] === value[j] &&
        source[pos] !== '&' && source[pos] !== '\\');
      add(pm + begin, pos - j + begin, j - begin);
    }
    return pm + value.length;
  }
  function visit(n: PMNode, ast: Ast | undefined, pos: number) {
    if (!ast?.position) return;
    const from = ast.position.start.offset + offset;
    if (n.isTextblock) {
      if (ast.type === 'code') leaf(ast, pos + 1);
      else if (ast.children?.length) {
        let cursor = pos + 1;
        for (const child of ast.children) cursor = leaf(child, cursor);
      } else add(pos + 1, from);
    } else if (n.isLeaf) {
      add(pos, from); add(pos + 1, ast.position.end.offset + offset);
    } else if (ast.type === 'tableCell') visit(n.firstChild!, ast, pos + 1);
    else {
      const shift = ast.type === 'listItem' && n.childCount > (ast.children?.length ?? 0) ? 1 : 0;
      n.forEach((c, rel, k) => visit(c, ast.children?.[k - shift], pos + 1 + rel));
    }
  }
  visit(block, ast, start);
  if (!spans.length) add(start + (block.isLeaf ? 0 : 1), range.from);
  return spans;
}

function translate(spans: Span[], pos: number, key: 'pm' | 'src', target: 'src' | 'pm') {
  let best = 0, distance = Infinity;
  for (const span of spans) {
    const within = Math.max(0, Math.min(span.length, pos - span[key]));
    const delta = Math.abs(pos - span[key] - within);
    if (delta < distance || (delta === distance && within === 0)) {
      distance = delta;
      best = span[target] + within;
    }
  }
  return best;
}

export function pmToSource(snapshot: Snapshot, pos: number) {
  const $pos = snapshot.doc.resolve(Math.max(0, Math.min(pos, snapshot.doc.content.size)));
  const index = Math.min($pos.index(0), snapshot.doc.childCount - 1);
  const range = snapshot.range(index);
  return Math.max(range.from, Math.min(range.to, translate(spansFor(snapshot, index), pos, 'pm', 'src')));
}
export function sourceToPm(snapshot: Snapshot, offset: number) {
  let lo = 0, hi = snapshot.doc.childCount - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (snapshot.range(mid).from > offset) hi = mid - 1;
    else lo = mid;
  }
  const start = snapshot.doc.resolve(0).posAtIndex(lo), end = start + snapshot.doc.child(lo).nodeSize;
  return Math.max(start, Math.min(end, translate(spansFor(snapshot, lo), offset, 'src', 'pm')));
}
