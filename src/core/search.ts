import type { Node as PMNode } from '@milkdown/kit/prose/model';

export interface SearchOptions { caseSensitive: boolean; wholeWord: boolean }
export interface SearchMatch { from: number; to: number }

/** Search the original string so Unicode case folding never changes source offsets. */
export function searchText(text: string, query: string, options: SearchOptions): SearchMatch[] {
  if (!query) return [];
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(escaped, options.caseSensitive ? 'gu' : 'giu');
  const word = /[\p{L}\p{N}\p{M}_]/u;
  const result: SearchMatch[] = [];
  for (const match of text.matchAll(pattern)) {
    const from = match.index!, to = from + match[0].length;
    if (options.wholeWord) {
      // Include the preceding surrogate when checking an astral Unicode letter.
      const before = text.slice(Math.max(0, from - 2), from);
      const after = text.slice(to, to + 2);
      if (word.test([...before].at(-1) ?? '') || word.test([...after][0] ?? '')) continue;
    }
    result.push({ from, to });
  }
  return result;
}

/**
 * Search only visible rendered textblocks in a ProseMirror document.
 * Hidden Markdown syntax (link URLs, image alt/src, Pandoc div fences, raw
 * opaque source blocks, math formulas, and Mermaid diagrams) is excluded so
 * match counts, highlights, navigation, and replacements stay 1:1 consistent.
 */
export function searchDocument(doc: PMNode, query: string, options: SearchOptions): SearchMatch[] {
  if (!query) return [];
  const result: SearchMatch[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (node.type.name === 'code_block' && node.attrs.language === 'mermaid') return false;
    const text = node.textBetween(0, node.content.size, '', '\uFFFC');
    for (const hit of searchText(text, query, options)) {
      if (text.slice(hit.from, hit.to).includes('\uFFFC')) continue;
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
  const idx = matches.findIndex(m => includeContaining ? m.to > anchor : m.from >= anchor);
  return idx >= 0 ? idx : 0;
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
