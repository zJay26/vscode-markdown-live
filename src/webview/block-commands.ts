import type { ResolvedPos } from '@milkdown/kit/prose/model';
import { TextSelection, type Command, type EditorState } from '@milkdown/kit/prose/state';
import { splitListItem } from '@milkdown/kit/prose/schema-list';
import { moveTableRow, isInTable, selectedRect, deleteRow } from 'prosemirror-tables';
import { schema } from '../core/schema';
import { edgeLength } from '../core/marks';

/** Depth of what "this line" means here: a list item, otherwise a whole block. */
function movableDepth($pos: ResolvedPos): number {
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type === schema.nodes.list_item) return d;
  let depth = $pos.depth;
  while (depth > 1 && !['doc', 'blockquote', 'pandoc_div', 'footnote_definition'].includes($pos.node(depth - 1).type.name)) depth--;
  return depth;
}
function current(state: EditorState) {
  const { $from, $to } = state.selection, depth = Math.min(movableDepth($from), $to.depth);
  const pos = depth ? $from.before(depth) : $from.pos, node = state.doc.nodeAt(pos);
  if (!node) return;
  const parent = state.doc.resolve(pos);
  return { pos, node, index: parent.index(), parent: parent.parent };
}
export function moveBlock(direction: -1 | 1): Command {
  return (state, dispatch) => {
    if (isInTable(state)) {
      const { top, bottom, map } = selectedRect(state);
      const to = top + direction;
      // The header row has to stay the header.
      if (bottom !== top + 1 || top === 0 || to < 1 || to >= map.height) return true;
      return moveTableRow({ from: top, to })(state, dispatch);
    }
    const block = current(state);
    if (!block) return false;
    const sibling = block.parent.maybeChild(block.index + direction);
    if (!sibling) return true;
    const start = direction < 0 ? block.pos - sibling.nodeSize : block.pos;
    const pair = direction < 0 ? [block.node, sibling] : [sibling, block.node];
    const tr = state.tr.replaceWith(start, start + block.node.nodeSize + sibling.nodeSize, pair);
    const shift = direction * sibling.nodeSize;
    const { anchor, head } = state.selection;
    tr.setSelection(TextSelection.between(tr.doc.resolve(anchor + shift), tr.doc.resolve(head + shift)));
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}
export function copyBlock(direction: -1 | 1): Command {
  return (state, dispatch) => {
    if (isInTable(state)) return false;
    const block = current(state);
    if (!block) return false;
    const tr = state.tr.insert(block.pos + block.node.nodeSize, block.node);
    if (direction > 0) {
      const { anchor, head } = state.selection, shift = block.node.nodeSize;
      tr.setSelection(TextSelection.between(tr.doc.resolve(anchor + shift), tr.doc.resolve(head + shift)));
    }
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}
export const deleteBlock: Command = (state, dispatch) => {
  if (isInTable(state)) return deleteRow(state, dispatch);
  const block = current(state);
  if (!block) return false;
  let { pos, node } = block;
  // A list without items is not a list.
  for (let $pos = state.doc.resolve(pos); $pos.depth && $pos.parent.childCount === 1; $pos = state.doc.resolve(pos)) { node = $pos.parent; pos = $pos.before(); }
  const tr = state.tr;
  if (state.doc.childCount === 1 && node === state.doc.firstChild) tr.replaceWith(pos, pos + node.nodeSize, schema.nodes.paragraph.create());
  else tr.delete(pos, pos + node.nodeSize);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))));
  dispatch?.(tr.scrollIntoView());
  return true;
};
/** A new item under a finished task is something still to do. */
export const newListItem: Command = (state, dispatch) => splitListItem(schema.nodes.list_item)(state, dispatch && (tr => {
  const { $from } = tr.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type !== schema.nodes.list_item) continue;
    if (node.attrs.checked) tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, checked: false });
    break;
  }
  dispatch(tr);
}));

/**
 * Bold, italic and strikethrough. Markdown cannot end them between punctuation
 * and a letter, so `注意：` in `注意：请` marks `注意`, as the saved file will.
 */
export function toggleInline(name: 'strong' | 'em' | 'strike'): Command {
  return (state, dispatch) => {
    const type = schema.marks[name], { $from, $to, empty } = state.selection;
    if (empty) {
      if (!$from.parent.inlineContent || !$from.parent.type.allowsMarkType(type)) return false;
      dispatch?.(type.isInSet(state.storedMarks ?? $from.marks()) ? state.tr.removeStoredMark(type) : state.tr.addStoredMark(type.create()));
      return true;
    }
    let from = $from.pos, to = $to.pos;
    if ($from.sameParent($to)) {
      const inside = state.doc.textBetween(from, to, '', '\ufffc');
      const before = [...state.doc.textBetween($from.start(), from, '', '\ufffc')].at(-1) ?? '';
      const after = [...state.doc.textBetween(to, $to.end(), '', '\ufffc')][0] ?? '';
      const head = edgeLength(inside, before), tail = edgeLength([...inside].reverse().join(''), after);
      if (head + tail < inside.length) { from += head; to -= tail; }
    }
    let allowed = false;
    state.doc.nodesBetween(from, to, node => { if (node.inlineContent && node.type.allowsMarkType(type)) allowed = true; });
    if (!allowed) return false;
    let everywhere = true;
    state.doc.nodesBetween(from, to, (node, _pos, parent) => {
      if (node.isInline && parent!.type.allowsMarkType(type) && node.textContent.trim() && !type.isInSet(node.marks)) everywhere = false;
    });
    const tr = everywhere ? state.tr.removeMark($from.pos, $to.pos, type) : state.tr.addMark(from, to, type.create());
    dispatch?.(tr.scrollIntoView());
    return true;
  };
}
