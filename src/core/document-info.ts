import type { Node as PMNode, ResolvedPos } from '@milkdown/kit/prose/model';

export interface Heading { text: string; level: number; pos: number; slug: string }
function measureText(text: string) {
  const characters = [...text.replace(/\s/gu, '')].length;
  const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
  const eastern = (text.match(cjk) ?? []).length;
  const western = (text.replace(cjk, ' ').match(/[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu) ?? []).length;
  return { characters, words: eastern + western, readingUnits: eastern * 4 + western * 7 };
}
export function textMetrics(text: string) {
  const { readingUnits, ...metrics } = measureText(text);
  return { ...metrics, minutes: Math.ceil(readingUnits / 1400) };
}

const infoCache = new WeakMap<PMNode, ReturnType<typeof collectInfo>>();
const blockMetrics = new WeakMap<PMNode, ReturnType<typeof measureText>>();
const units = new WeakMap<PMNode, number>();
function metricsFor(node: PMNode) {
  let result = blockMetrics.get(node);
  if (!result) { result = measureText(node.textContent); blockMetrics.set(node, result); }
  return result;
}

/** For text-only edits the enclosing paragraph is the only textblock that
 * can have changed. Preserve slugs and task counts, shifting later anchors. */
export function trackTextMetrics(prev: PMNode, next: PMNode, $from: ResolvedPos, delta: number) {
  const old = infoCache.get(prev);
  if (!old || $from.parent.type.name === 'heading') return;
  // The text-only step preserves every ancestor index. Walking that path
  // avoids resolving an absolute position through all preceding siblings.
  const before = $from.parent;
  let after = next;
  for (let i = 0; i < $from.depth; i++) after = after.child($from.index(i));
  if (!before.sameMarkup(after)) return;
  const a = before.type.name === 'code_block' ? { characters: 0, words: 0, readingUnits: 0 } : metricsFor(before);
  const b = before.type.name === 'code_block' ? a : metricsFor(after);
  const readingUnits = units.get(prev)! + b.readingUnits - a.readingUnits;
  const headings = delta && (old.headings.at(-1)?.pos ?? -1) > $from.pos
    ? old.headings.map(h => h.pos > $from.pos ? { ...h, pos: h.pos + delta } : h)
    : old.headings;
  units.set(next, readingUnits);
  infoCache.set(next, {
    ...old, headings,
    characters: old.characters + b.characters - a.characters, words: old.words + b.words - a.words,
    minutes: Math.ceil(readingUnits / 1400)
  });
}

function collectInfo(doc: PMNode) {
  const headings: Heading[] = [], usedSlugs = new Set<string>();
  const suffixes = new Map<string, number>();
  let tasks = 0, completed = 0, characters = 0, words = 0, readingUnits = 0;
  doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const base = node.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, '').replace(/\s/g, '-');
      let slug = base, suffix = suffixes.get(base) ?? 0;
      while (usedSlugs.has(slug)) slug = `${base}-${++suffix}`;
      suffixes.set(base, suffix);
      usedSlugs.add(slug);
      headings.push({ text: node.textContent, level: node.attrs.level, pos, slug });
    }
    if (node.type.name === 'list_item' && node.attrs.checked !== null) { tasks++; if (node.attrs.checked) completed++; }
    if (node.isTextblock) {
      if (node.type.name !== 'code_block') {
        const metrics = metricsFor(node);
        characters += metrics.characters; words += metrics.words; readingUnits += metrics.readingUnits;
      }
      return false;
    }
  });
  units.set(doc, readingUnits);
  return { headings, tasks, completed, characters, words, minutes: Math.ceil(readingUnits / 1400) };
}

/** ProseMirror documents are immutable: moving a selection reuses the same result. */
export function documentInfo(doc: PMNode) {
  let result = infoCache.get(doc);
  if (!result) { result = collectInfo(doc); infoCache.set(doc, result); }
  return result;
}
