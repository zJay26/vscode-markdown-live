import { diffSequences } from './diff';
import type { ChangeRange } from './protocol';

/**
 * Compare with the committed text by line, the way VS Code's own gutter does.
 * Line endings are ignored: Git may check files out with different ones.
 */
export function lineChanges(base: string, text: string): ChangeRange[] {
  if (base === text) return [];
  const before = base.split(/\r?\n/), after = text.split(/\r?\n/);
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const ranges: ChangeRange[] = [];
  for (const { aFrom, aTo, bFrom, bTo } of diffSequences(before, after, 3000) ?? []) {
    let first = bFrom, last = bTo - 1;
    // Blank lines only separate blocks here, so they carry no marker.
    while (first <= last && !after[first].trim()) first++;
    while (last >= first && !after[last].trim()) last--;
    if (first <= last) ranges.push({ kind: aFrom === aTo ? 'added' : 'modified', from: starts[first], to: starts[last] + after[last].length });
    else if (before.slice(aFrom, aTo).some(line => line.trim())) {
      const at = Math.min(starts[Math.min(bFrom, starts.length - 1)], text.length);
      ranges.push({ kind: 'deleted', from: at, to: at });
    }
  }
  return ranges;
}
