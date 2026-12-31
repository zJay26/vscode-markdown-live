/** Half-open ranges into both sequences. Hunks are ordered and never touch. */
export interface Hunk { aFrom: number; aTo: number; bFrom: number; bTo: number }

/**
 * Myers' greedy diff. Returns undefined once the inputs differ by more than
 * `limit` insertions and deletions, so callers can choose a cheaper fallback
 * instead of blocking the editor on two unrelated texts.
 */
export function diffSequences(a: readonly string[], b: readonly string[], limit = 2000): Hunk[] | undefined {
  let start = 0, aEnd = a.length, bEnd = b.length;
  while (start < aEnd && start < bEnd && a[start] === b[start]) start++;
  while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) { aEnd--; bEnd--; }
  const n = aEnd - start, m = bEnd - start;
  if (!n && !m) return [];
  if (!n || !m) return [{ aFrom: start, aTo: aEnd, bFrom: start, bTo: bEnd }];
  const max = Math.min(limit, n + m), offset = max + 1;
  const reach = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  search: for (let d = 0; d <= max; d++) {
    trace.push(reach.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && reach[offset + k - 1] < reach[offset + k + 1]);
      let x = down ? reach[offset + k + 1] : reach[offset + k - 1] + 1, y = x - k;
      while (x < n && y < m && a[start + x] === b[start + y]) { x++; y++; }
      reach[offset + k] = x;
      if (x >= n && y >= m) { found = d; break search; }
    }
  }
  if (found < 0) return;
  const hunks: Hunk[] = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    // Row d was saved before it was written, so it holds the ends of row d - 1.
    const row = trace[d], at = (k: number) => row[k + d + 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prev = down ? k + 1 : k - 1;
    const px = at(prev), py = px - prev;
    const aFrom = start + px, bFrom = start + py, aTo = down ? aFrom : aFrom + 1, bTo = down ? bFrom + 1 : bFrom;
    const last = hunks.at(-1);
    if (last && last.aFrom === aTo && last.bFrom === bTo) { last.aFrom = aFrom; last.bFrom = bFrom; }
    else hunks.push({ aFrom, aTo, bFrom, bTo });
    x = px; y = py;
  }
  return hunks.reverse();
}

const tokens = (text: string) => text.match(/\r\n|[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu) ?? [];

/**
 * Three-way merge: replay the changes from `base` to `next` on top of `raw`,
 * which spells the same content as `base` in the author's own Markdown style.
 * Where both rewrote the same characters, `next` wins. Touching is no conflict.
 * `nextFirst` orders two insertions at the same place. The caller verifies that
 * the result still means the same as `next`.
 */
export function mergeText(base: string, raw: string, next: string, nextFirst = false): string | undefined {
  if (base === raw) return next;
  if (base === next) return raw;
  const o = tokens(base), a = tokens(raw), b = tokens(next);
  const mine = diffSequences(o, a, 600), theirs = diffSequences(o, b, 600);
  if (!mine || !theirs) return;
  const result: string[] = [];
  let i = 0, j = 0, cursor = 0;
  while (i < mine.length || j < theirs.length) {
    const x = mine[i], y = theirs[j];
    const order = x && y ? x.aFrom - y.aFrom || x.aTo - y.aTo || (nextFirst ? 1 : -1) : 0;
    const first = !y || (x && order < 0) ? x : y;
    let from = first.aFrom, to = first.aTo;
    const i0 = i, j0 = j;
    if (first === x) i++; else j++;
    const overlaps = (h?: Hunk) => !!h && h.aFrom < to && h.aTo > from;
    for (let grew = true; grew;) {
      grew = false;
      if (overlaps(mine[i])) { to = Math.max(to, mine[i++].aTo); grew = true; }
      if (overlaps(theirs[j])) { to = Math.max(to, theirs[j++].aTo); grew = true; }
    }
    for (; cursor < from; cursor++) result.push(o[cursor]);
    const [side, hunks, k0, k1] = j > j0 ? [b, theirs, j0, j] as const : [a, mine, i0, i] as const;
    // The union can start or end in text this side left alone.
    const head = hunks[k0], tail = hunks[k1 - 1];
    for (let k = head.bFrom - (head.aFrom - from); k < tail.bTo + (to - tail.aTo); k++) result.push(side[k]);
    cursor = to;
  }
  for (; cursor < o.length; cursor++) result.push(o[cursor]);
  return result.join('');
}
