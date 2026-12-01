export interface Edit { from: number; to: number; text: string }
export interface Settings { fontSize: number; lineHeight: number; contentWidth: number; assetsDirectory: string }
export type ClientMessage =
  | { type: 'ready' }
  | { type: 'edit'; id: string; version: number; edits: Edit[] }
  | { type: 'source'; offset: number }
  | { type: 'undo' | 'redo' | 'save' }
  | { type: 'image'; id: string; name: string; bytes: number[] }
  | { type: 'resolveImages'; paths: string[] }
  | { type: 'openLink'; href: string }
  | { type: 'copy'; text: string }
  | { type: 'recover'; id: string; text: string };
export type HostMessage =
  | { type: 'document'; text: string; version: number; settings: Settings; name: string; dirty: boolean }
  | { type: 'ack'; id: string; version: number; text: string; dirty: boolean }
  | { type: 'conflict'; id: string; text: string; version: number; dirty: boolean; reason: string }
  | { type: 'recovered'; id: string; error?: string }
  | { type: 'image'; id: string; path?: string; error?: string }
  | { type: 'images'; urls: Record<string, string> }
  | { type: 'saved'; success: boolean; dirty: boolean }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string };

export function validatedEdits(source: string, edits: Edit[]): Edit[] {
  const sorted = [...edits].sort((a, b) => a.from - b.from);
  let end = 0;
  for (const e of sorted) {
    if (!Number.isInteger(e.from) || !Number.isInteger(e.to) || e.from < end || e.to < e.from || e.to > source.length || typeof e.text !== 'string') throw new Error('无效或重叠的文本修改');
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
export function rebaseEdits(edits: Edit[], remote: Edit[]): Edit[] | null {
  const result = edits.map(e => ({ ...e }));
  for (const change of [...remote].sort((a,b) => b.from-a.from)) {
    for (const local of result) {
      if (change.to < local.from || (change.to === local.from && change.from !== change.to)) {
        const delta = change.text.length - (change.to - change.from); local.from += delta; local.to += delta;
      } else if (change.from > local.to || (change.from === local.to && local.from !== local.to)) {
        // Disjoint edit after the local range.
      } else return null;
    }
  }
  return result;
}
