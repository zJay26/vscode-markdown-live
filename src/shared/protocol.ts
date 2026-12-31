export interface Edit { from: number; to: number; text: string }
export interface Settings { fontSize: number; lineHeight: number; contentWidth: number; assetsDirectory: string; remoteImages?: 'https' | 'ask' | 'never'; language?: 'en' | 'zh'; historyAck?: boolean; focusShortcut?: boolean; toolbar?: boolean; theme?: Theme; readOnly?: boolean }
export type Theme = 'auto' | 'light' | 'dark';
export interface ChangeRange { kind: 'added' | 'modified' | 'deleted'; from: number; to: number }
/** Severity uses VS Code's numbers: 0 error, 1 warning, 2 information, 3 hint. */
export interface Problem { from: number; to: number; severity: number; message: string; source?: string }
export type ClientMessage =
  | { type: 'ready' }
  | { type: 'edit'; id: string; version: number; edits: Edit[] }
  | { type: 'source'; offset: number }
  | { type: 'undo' | 'redo'; id?: string }
  | { type: 'save' }
  | { type: 'image'; id: string; name: string; bytes: ArrayBuffer | number[] }
  | { type: 'resolveImages'; paths: string[]; approved?: boolean }
  | { type: 'openLink'; href: string }
  | { type: 'copy'; text: string }
  | { type: 'recover'; id: string; text: string }
  | { type: 'setting'; name: 'theme'; value: Theme }
  | { type: 'setting'; name: 'toolbar'; value: boolean }
  | { type: 'openChanges' }
  | { type: 'linkTargets'; id: string; query: string }
  | { type: 'rename'; id: string; version: number; offset: number; name?: string };
export type HostMessage =
  | { type: 'document'; text: string; version: number; settings: Settings; name: string; dirty: boolean; baseVersion?: number; changes?: Edit[][] }
  | { type: 'ack'; id: string; version: number; text?: string; dirty: boolean; changes?: Edit[][] }
  | { type: 'requestSource' }
  | { type: 'command'; action: string; text?: string }
  | { type: 'historyDone'; id: string; text: string; version: number; dirty: boolean; success: boolean }
  | { type: 'conflict'; id: string; text: string; version: number; dirty: boolean; reason: string }
  | { type: 'recovered'; id: string; error?: string }
  | { type: 'image'; id: string; path?: string; error?: string }
  | { type: 'images'; urls: Record<string, string> }
  | { type: 'saved'; success: boolean; dirty: boolean }
  | { type: 'annotations'; version: number; changes: ChangeRange[]; problems: Problem[] }
  | { type: 'linkTargets'; id: string; items: { path: string; label: string }[] }
  | { type: 'rename'; id: string; name?: string; error?: string }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string };

export function validatedEdits(source: string, edits: Edit[]): Edit[] {
  return validatedRanges(source.length, edits);
}
export function validatedRanges(length: number, edits: Edit[]): Edit[] {
  const sorted = [...edits].sort((a, b) => a.from - b.from);
  let end = 0;
  for (const e of sorted) {
    if (!Number.isInteger(e.from) || !Number.isInteger(e.to) || e.from < end || e.to < e.from || e.to > length || typeof e.text !== 'string') throw new Error('无效或重叠的文本修改');
    end = e.to;
  }
  return sorted;
}
export function applyEdits(source: string, edits: Edit[]): string {
  const parts: string[] = [];
  let cursor = 0;
  for (const e of validatedEdits(source, edits)) {
    parts.push(source.slice(cursor, e.from), e.text);
    cursor = e.to;
  }
  return parts.join('') + source.slice(cursor);
}
export function minimalEdit(before: string, after: string): Edit[] {
  if (before === after) return [];
  let from = 0, a = before.length, b = after.length;
  while (from < a && from < b && before[from] === after[from]) from++;
  // VS Code positions cannot address the middle of a CRLF. Keep surrogate
  // pairs intact as well, including when one side of the change is empty.
  const splitsPair = (text: string, pos: number) => pos > 0 && pos < text.length && (
    (text[pos - 1] === '\r' && text[pos] === '\n') ||
    (/[\uD800-\uDBFF]/.test(text[pos - 1]) && /[\uDC00-\uDFFF]/.test(text[pos]))
  );
  if (splitsPair(before, from) || splitsPair(after, from)) from--;
  while (a > from && b > from && before[a - 1] === after[b - 1]) { a--; b--; }
  if (splitsPair(before, a) || splitsPair(after, b)) { a++; b++; }
  return [{ from, to: a, text: after.slice(from, b) }];
}
/**
 * Local and remote ranges are both relative to the original version. Walk
 * non-overlapping ranges in source order so a formatter touching thousands of
 * lines does not turn a bulk replacement into a quadratic scan. Keep caller
 * order in the result, including for multiple insertions at the same offset.
 */
export function rebaseEdits(edits: Edit[], remote: Edit[]): Edit[] | null {
  const result = edits.map(e => ({ ...e }));
  const ordered = [...remote].sort((a, b) => a.from - b.from || a.to - b.to);
  let cursor = 0, delta = 0;
  for (const local of [...result].sort((a, b) => a.from - b.from || a.to - b.to)) {
    while (cursor < ordered.length) {
      const change = ordered[cursor];
      // A replacement ending at our start is disjoint. An insertion at
      // our start has ambiguous ordering and must be reconciled explicitly.
      if (change.to < local.from || (change.to === local.from && change.from !== change.to)) {
        delta += change.text.length - (change.to - change.from);
        cursor++;
      } else if (change.from > local.to || (change.from === local.to && local.from !== local.to)) {
        break;
      } else return null;
    }
    local.from += delta;
    local.to += delta;
  }
  return result;
}

/** Every batch is expressed in the coordinates of the preceding version. */
export function rebaseThrough(edits: Edit[], changes: Edit[][]): Edit[] | null {
  let current = edits;
  for (const batch of changes) {
    const next = rebaseEdits(current, batch);
    if (!next) return null;
    current = next;
  }
  return current;
}
