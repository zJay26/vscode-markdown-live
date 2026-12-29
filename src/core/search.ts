import type { Node as PMNode } from '@milkdown/kit/prose/model';

export interface SearchOptions { caseSensitive: boolean; wholeWord: boolean; includeCode?: boolean }
export interface SearchMatch { from: number; to: number }

/** Search the original string so Unicode case folding never changes source offsets. */
export function searchText(text: string, query: string, options: SearchOptions): SearchMatch[] {
  if (!query) return [];
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(escaped, options.caseSensitive ? 'gu' : 'giu');
  return findInText(text, pattern, options.wholeWord);
}
function findInText(text: string, pattern: RegExp, wholeWord: boolean) {
  const word = /[\p{L}\p{N}\p{M}_]/u;
  const result: SearchMatch[] = [];
  for (const match of text.matchAll(pattern)) {
    const from = match.index!, to = from + match[0].length;
    if (wholeWord) {
      // Include the preceding surrogate when checking an astral Unicode letter.
      const before = text.slice(Math.max(0, from - 2), from);
      const after = text.slice(to, to + 2);
      if (word.test([...before].at(-1) ?? '') || word.test([...after][0] ?? '')) continue;
    }
    result.push({ from, to });
  }
  return result;
}

// Keep just the most recent query per immutable text block. Hits use local
// positions so they stay valid even after an earlier paragraph changes length.
const hitCache = new WeakMap<PMNode, { key: string; hits: SearchMatch[] }>();

/**
 * Search only visible rendered textblocks in a ProseMirror document.
 * Hidden Markdown syntax (link URLs, image alt/src, Pandoc div fences, raw
 * opaque source blocks, math formulas, and Mermaid diagrams) is excluded so
 * match counts, highlights, navigation, and replacements stay 1:1 consistent.
 */
export function searchDocument(doc: PMNode, query: string, options: SearchOptions): SearchMatch[] {
  if (!query) return [];
  const result: SearchMatch[] = [];
  const key = (options.caseSensitive ? '1' : '0') + (options.wholeWord ? '1' : '0') + query;
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(escaped, options.caseSensitive ? 'gu' : 'giu');
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (node.type.name === 'code_block' && (node.attrs.language === 'mermaid' || options.includeCode === false)) return false;
    let cached = hitCache.get(node);
    if (cached?.key !== key) {
      const text = node.textBetween(0, node.content.size, '', '\uFFFC');
      const hits = findInText(text, pattern, options.wholeWord)
        .filter(hit => !text.slice(hit.from, hit.to).includes('\uFFFC'));
      hitCache.set(node, cached = { key, hits });
    }
    for (const hit of cached.hits) {
      result.push({ from: pos + 1 + hit.from, to: pos + 1 + hit.to });
    }
    return false;
  });
  return result;
}

/**
 * Choose the next match index relative to `anchor`, wrapping to 0 when no match
 * appears at or after `anchor`. When `includeContaining` is true, a match that
 * spans across `anchor` is selected first (VS Code incremental find behavior).
 */
export function pickMatchIndex(matches: readonly SearchMatch[], anchor: number, includeContaining = false): number {
  if (!matches.length) return -1;
  let lo = 0, hi = matches.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (includeContaining ? matches[mid].to > anchor : matches[mid].from >= anchor) hi = mid;
    else lo = mid + 1;
  }
  return lo === matches.length ? 0 : lo;
}

export function replaceMatches(text: string, matches: SearchMatch[], replacement: string): string {
  const parts: string[] = []; let cursor = 0;
  for (const match of matches) {
    parts.push(text.slice(cursor, match.from), replacement);
    cursor = match.to;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}
