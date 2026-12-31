import type { Ast } from './markdown';

const wrappers = new Set(['strong', 'emphasis', 'delete']);
const isSpace = (ch: string) => /^\s/u.test(ch);
const isPunctuation = (ch: string) => /^[\p{P}\p{S}]/u.test(ch);
/** Letters and digits of any script: the characters that block a delimiter. */
export const isWordLike = (ch: string) => !!ch && !isSpace(ch) && !isPunctuation(ch);

/** Number of character references the serializer needed around `*`, `_`, `~`. */
export function needsEntity(text: string): number {
  return text.match(/(?<!\\)&#x[\da-f]+;/gi)?.length ?? 0;
}

const lastChar = (node?: Ast): string => !node ? '' : node.children ? lastChar(node.children.at(-1)) : [...(node.type === 'text' ? node.value ?? '' : '`')].at(-1) ?? '';
const firstChar = (node?: Ast): string => !node ? '' : node.children ? firstChar(node.children[0]) : [...(node.type === 'text' ? node.value ?? '' : '`')][0] ?? '';

function append(nodes: Ast[], node: Ast) {
  const last = nodes.at(-1);
  if (node.type === 'text' && last?.type === 'text') nodes[nodes.length - 1] = { ...last, value: last.value! + node.value! };
  else if (node.type !== 'text' || node.value) nodes.push(node);
}

/**
 * How many characters of `text` must leave a mark at this edge. Only a letter
 * outside makes punctuation inside a problem: `**注意：**请` never closes, while
 * `**注意**：请` reads the same and works in every Markdown renderer.
 */
export function edgeLength(text: string, outside: string): number {
  const chars = [...text];
  let count = 0, size = 0;
  const blocked = isWordLike(outside);
  while (count < chars.length && (isSpace(chars[count]) || (blocked && isPunctuation(chars[count])))) size += chars[count++].length;
  return size;
}

/** Take line breaks, spaces and blocking punctuation off one end of a mark. */
function shed(children: Ast[], outside: string, end: 0 | -1): Ast[] {
  const removed: Ast[] = [];
  for (let edge = children.at(end); edge; edge = children.at(end)) {
    let rest = '';
    if (edge.type === 'text') {
      const text = edge.value!;
      const size = edgeLength(end ? [...text].reverse().join('') : text, outside);
      if (!size) break;
      const at = end ? text.length - size : size;
      rest = end ? text.slice(0, at) : text.slice(at);
      removed.push({ ...edge, value: end ? text.slice(at) : text.slice(0, at) });
    } else if (edge.type === 'break') { removed.push(edge); outside = ''; }
    else break;
    if (rest) { children[end ? children.length - 1 : 0] = { ...edge, value: rest }; break; }
    if (end) children.pop(); else children.shift();
  }
  return removed;
}

function settle(nodes: Ast[], before: string, after: string): Ast[] {
  const result: Ast[] = [];
  nodes.forEach((node, i) => {
    const left = result.length ? lastChar(result.at(-1)) : before;
    const right = i + 1 < nodes.length ? firstChar(nodes[i + 1]) : after;
    if (!node.children) { append(result, node); return; }
    if (!wrappers.has(node.type)) { result.push({ ...node, children: settle(node.children, '', '') }); return; }
    const children = settle(node.children, left, right);
    const head = shed(children, left, 0), tail = shed(children, right, -1);
    if (!children.length && [...head, ...tail].some(part => part.type === 'text' && part.value!.trim())) {
      // A mark around nothing but punctuation has to stay where it is.
      result.push(node); return;
    }
    for (const part of head) append(result, part);
    if (!children.length) return;
    result.push({ ...node, children });
    for (const part of tail.reverse()) append(result, part);
  });
  return result;
}
/** Move edge punctuation and spaces out of bold, italic and strikethrough. */
const inlineBlocks = new Set(['paragraph', 'heading', 'tableCell']);
export function settleMarks(node: Ast): Ast {
  if (!node.children) return node;
  const inline = inlineBlocks.has(node.type);
  return { ...node, children: inline ? settle(node.children, '', '') : node.children.map(settleMarks) };
}

const isEmpty = (node: Ast): boolean => node.type !== 'text' && !!node.children && node.children.every(isEmpty);
/**
 * Blocks in a tight item that would join the line above them: a paragraph
 * behind a nested list, and an empty item, whose `-` underlines a heading.
 */
export function needsBlank(previous: Ast, block: Ast) {
  if (block.type === 'paragraph') return previous.type !== 'heading';
  return block.type === 'list' && previous.type === 'paragraph' && !!block.children?.[0] && isEmpty(block.children[0]);
}
/** The editor puts an empty line first in every item; `- - nested` has none. */
export function itemBlocks(item: Ast): Ast[] {
  const blocks = item.children ?? [];
  return item.type === 'listItem' && blocks.length > 1 && blocks[0].type === 'paragraph' && isEmpty(blocks[0]) ? blocks.slice(1) : blocks;
}
export function prepare(node: Ast): Ast {
  if (!node.children) return node;
  if (inlineBlocks.has(node.type)) {
    // Markdown has no spaces or line breaks at the ends of a block. Without
    // this, a space typed before the next word is saved as `&#x20;`.
    const children = [...node.children];
    return shed(children, '', 0).length + shed(children, '', -1).length ? { ...node, children } : node;
  }
  const blocks = itemBlocks(node);
  let changed = blocks !== node.children;
  const children = blocks.map(child => { const next = prepare(child); changed ||= next !== child; return next; });
  const loose = node.type === 'listItem' && !node.spread && children.some((child, i) =>
    i > 0 && children[i - 1].type !== child.type && needsBlank(children[i - 1], child));
  return changed || loose ? { ...node, children, ...(loose ? { spread: true } : {}) } : node;
}
