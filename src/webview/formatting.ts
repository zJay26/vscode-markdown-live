import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { Transaction } from '@milkdown/kit/prose/state';
import type { Node as PMNode } from '@milkdown/kit/prose/model';
import type { SearchMatch } from '../core/search';

/**
 * InputRule matches rendered text, where each non-text inline occupies one
 * U+FFFC. Never reconstruct the matched content from that lossy projection.
 * The closing delimiter may already be in the document (compositionend), or
 * the final keystroke may still be in flight (handleTextInput).
 */
export function markdownRule(regexp: RegExp, mark: string) {
  return new InputRule(regexp, (state, match, start, end) => {
    if (!state.selection.empty) return null;
    const value = match[1];
    const width = (match[0].length - value.length) / 2;
    const from = start + width, to = from + value.length;
    if (!Number.isInteger(width) || !value || from < 0 || to > end || /^\s|\s$/u.test(value)) return null;
    const $from = state.doc.resolve(from);
    const type = state.schema.marks[mark];
    if (!$from.sameParent(state.doc.resolve(end)) || !$from.parent.type.allowsMarkType(type)) return null;
    if (state.doc.textBetween(start, end, '', '\ufffc') !== match[0].slice(0, end - start)) return null;
    let safe = true;
    state.doc.nodesBetween(from, to, node => {
      if (node.isInline && ((!node.isText && type.spec.code) || node.marks.some(m =>
        m.type !== type && (type.excludes(m.type) || m.type.excludes(type))))) safe = false;
    });
    if (!safe) return null;
    const tr = state.tr;
    if (end > to) tr.delete(to, end);
    tr.delete(start, from).addMark(start, start + value.length, type.create());
    return tr.removeStoredMark(type);
  }, { inCodeMark: false });
}

type Outcome = 'changed' | 'unchanged' | 'unsafe';

/** Ambiguous style boundaries cannot be flattened without losing markup. */
export function replaceRange(tr: Transaction, from: number, to: number, replacement: string): Outcome {
  if (from >= to || !tr.doc.resolve(from).sameParent(tr.doc.resolve(to))) return 'unsafe';
  if (tr.doc.textBetween(from, to, '', '\ufffc') === replacement) return 'unchanged';
  const node = tr.doc.nodeAt(from);
  if (!node?.isText || tr.doc.resolve(from).textOffset + (to - from) > node.nodeSize) return 'unsafe';
  if (replacement) tr.replaceWith(from, to, tr.doc.type.schema.text(replacement, node.marks));
  else tr.delete(from, to);
  return 'changed';
}

/**
 * Matches from searchDocument are ordered and non-overlapping. Group adjacent
 * hits in each text run into one step instead of rebuilding that run per hit.
 * Cross-run matches are reported separately, including unchanged ones.
 */
export function replaceRanges(tr: Transaction, points: readonly SearchMatch[], replacement: string) {
  const counts = { changed: 0, unchanged: 0, unsafe: 0 };
  if (!points.length) return counts;
  const changes: { from: number; to: number; node: PMNode; text: string }[] = [];
  let index = 0;
  tr.doc.nodesBetween(points[0].from, points[points.length - 1].to, (node, pos) => {
    if (!node.isText || !node.text) return;
    const end = pos + node.nodeSize;
    let start = -1, cursor = -1;
    const parts: string[] = [];
    while (index < points.length && points[index].from < end) {
      const { from, to } = points[index++];
      if (from < pos || to > end) {
        if (tr.doc.textBetween(from, to, '', '\ufffc') === replacement) counts.unchanged++;
        else counts.unsafe++;
      } else if (node.text.slice(from - pos, to - pos) === replacement) counts.unchanged++;
      else {
        if (start < 0) start = from;
        else parts.push(node.text.slice(cursor - pos, from - pos));
        parts.push(replacement);
        cursor = to;
        counts.changed++;
      }
    }
    if (start >= 0) changes.push({ from: start, to: cursor, node, text: parts.join('') });
  });
  counts.unsafe += points.length - index;
  for (let i = changes.length - 1; i >= 0; i--) {
    const { from, to, node, text } = changes[i];
    if (text) tr.replaceWith(from, to, tr.doc.type.schema.text(text, node.marks));
    else tr.delete(from, to);
  }
  return counts;
}
