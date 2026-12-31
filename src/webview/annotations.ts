import type { Node as PMNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import type { ChangeRange, Problem } from '../shared/protocol';
import { sourceToPm, type Snapshot } from '../core/snapshot';
import { schema } from '../core/schema';
import { t } from './i18n';
import './annotations.css';

export interface PlacedProblem { from: number; to: number; severity: number; message: string }
interface PlacedChange { kind: ChangeRange['kind']; from: number; to: number }
interface State { problems: DecorationSet; changes: PlacedChange[] }
const key = new PluginKey<State>('annotations');
const names = ['error', 'warning', 'info', 'hint'];

/** A range in hidden syntax, such as a link target, marks what it belongs to. */
function visible(doc: PMNode, from: number, to: number): { from: number; to: number } | undefined {
  if (to > from && doc.textBetween(from, to, '', '\ufffc').trim()) return { from, to };
  const $pos = doc.resolve(from), index = $pos.index();
  if (!$pos.parent.inlineContent) return $pos.nodeAfter ? { from, to: from + $pos.nodeAfter.nodeSize } : undefined;
  const near = [$pos.nodeBefore ? index - ($pos.textOffset ? 0 : 1) : index, index];
  for (const i of near) {
    const child = $pos.parent.maybeChild(i), link = child && schema.marks.link.isInSet(child.marks);
    if (child && !link && child.isAtom && !child.isText) return { from: $pos.posAtIndex(i), to: $pos.posAtIndex(i + 1) };
    if (!link) continue;
    let first = i, last = i + 1;
    while (first > 0 && link.isInSet($pos.parent.child(first - 1).marks)) first--;
    while (last < $pos.parent.childCount && link.isInSet($pos.parent.child(last).marks)) last++;
    return { from: $pos.posAtIndex(first), to: $pos.posAtIndex(last) };
  }
  return $pos.parent.content.size ? { from: $pos.start(), to: $pos.end() } : undefined;
}

export function annotationPlugin() {
  return new Plugin<State>({
    key,
    state: {
      init: () => ({ problems: DecorationSet.empty, changes: [] }),
      apply(tr, state) {
        const next = tr.getMeta(key) as State | undefined;
        if (next) return next;
        if (!tr.docChanged) return state;
        return {
          problems: state.problems.map(tr.mapping, tr.doc),
          changes: state.changes.map(c => ({ ...c, from: tr.mapping.map(c.from, -1), to: tr.mapping.map(c.to, 1) })),
        };
      },
    },
    props: { decorations: state => key.getState(state)?.problems },
  });
}
export function annotate(tr: Transaction, snapshot: Snapshot, changes: ChangeRange[], problems: Problem[]) {
  const decorations: Decoration[] = [];
  for (const { severity, message, source, ...range } of problems) {
    const place = visible(tr.doc, sourceToPm(snapshot, range.from), sourceToPm(snapshot, range.to));
    if (!place) continue;
    const spec: PlacedProblem = { ...place, severity, message };
    const attrs = { class: `problem problem-${names[severity] ?? 'hint'}`, title: source ? `${message} (${source})` : message };
    const node = tr.doc.nodeAt(place.from);
    decorations.push(node && !node.isText && place.to === place.from + node.nodeSize
      ? Decoration.node(place.from, place.to, attrs, spec) : Decoration.inline(place.from, place.to, attrs, spec));
  }
  const placed = changes.map(c => {
    // A line starts with markers that are not in the document. Their nearest
    // text would be the end of the line before.
    const line = snapshot.text.slice(c.from, c.kind === 'deleted' ? c.from + 200 : c.to);
    const from = c.from + (/^(?:[ \t>|]+|(?:[-+*]|\d{1,9}[.)])[ \t]+|\[[ xX]\][ \t]+|#{1,6}[ \t]+)*/.exec(line)?.[0].length ?? 0);
    return { kind: c.kind, from: sourceToPm(snapshot, from), to: sourceToPm(snapshot, Math.max(from, c.to)) };
  });
  return tr.setMeta(key, { problems: DecorationSet.create(tr.doc, decorations), changes: placed } satisfies State);
}
export function problemsIn(state: EditorState): PlacedProblem[] {
  return (key.getState(state)?.problems.find() ?? []).map(d => ({ ...(d.spec as PlacedProblem), from: d.from, to: d.to }))
    .sort((a, b) => a.from - b.from || a.severity - b.severity);
}
export function hasChanges(state: EditorState) { return !!key.getState(state)?.changes.length; }

/** The row, item line or block a position belongs to; code keeps single lines. */
function box(view: EditorView, pos: number): { top: number; bottom: number } | undefined {
  const $pos = view.state.doc.resolve(Math.max(0, Math.min(pos, view.state.doc.content.size)));
  if ($pos.parent.type === schema.nodes.code_block && $pos.parent.attrs.language !== 'mermaid') {
    try { return view.coordsAtPos(pos); } catch { return; }
  }
  let depth = $pos.depth;
  for (let d = depth; d > 0; d--) if ($pos.node(d).type === schema.nodes.table_row) depth = d;
  const dom = depth ? view.nodeDOM($pos.before(depth)) : view.nodeDOM($pos.posAtIndex(Math.min($pos.index(), view.state.doc.childCount - 1)));
  return dom instanceof HTMLElement ? dom.getBoundingClientRect() : undefined;
}
/**
 * Bars beside the text for uncommitted changes. They live next to the document
 * rather than in it, so copying, searching and editing never meet them.
 */
export function paintChanges(view: EditorView, gutter: HTMLElement) {
  const changes = key.getState(view.state)?.changes ?? [];
  if (!changes.length) { if (gutter.childElementCount) gutter.replaceChildren(); return; }
  const frame = gutter.getBoundingClientRect(), scale = frame.width / gutter.offsetWidth || 1;
  const bars: HTMLElement[] = [];
  let previous = '';
  for (const change of changes) {
    const first = box(view, change.from), last = change.kind === 'deleted' ? first : box(view, change.to);
    if (!first || !last) continue;
    const bar = document.createElement('button');
    bar.type = 'button'; bar.tabIndex = -1; bar.dataset.action = 'open-changes';
    bar.className = `change change-${change.kind}`;
    bar.title = t({ added: '新增内容 · 点击查看改动', modified: '修改过的内容 · 点击查看改动', deleted: '此处删除过内容 · 点击查看改动' }[change.kind]);
    const top = (first.top - frame.top) / scale, height = change.kind === 'deleted' ? 0 : (last.bottom - first.top) / scale;
    const place = `${change.kind} ${Math.round(top)} ${Math.round(height)}`;
    if (place === previous) continue;
    previous = place;
    bar.style.top = `${top}px`;
    if (height) bar.style.height = `${Math.max(4, height)}px`;
    bars.push(bar);
  }
  gutter.replaceChildren(...bars);
}
