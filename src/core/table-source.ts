import { semantic, type Ast, type SourceDocument } from './markdown';

const wide = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
/** Columns a monospaced CJK font needs, which is how authors align tables. */
function displayWidth(text: string) {
  let width = 0;
  for (const ch of text.normalize('NFC')) width += wide.test(ch) ? 2 : /\p{M}/u.test(ch) ? 0 : 1;
  return width;
}
const codeUnits = (text: string) => text.length;

/** The inline content of a cell, without the pipes or the padding. */
function content(source: SourceDocument, cell: Ast) {
  const children = cell.children ?? [];
  return children.length ? source.text.slice(children[0].position!.start.offset, children.at(-1)!.position!.end.offset) : '';
}
function generated(source: SourceDocument, cell: Ast) {
  // Let the table serializer decide about pipes and line breaks in cells.
  const line = source.generate({ type: 'table', align: [null], children: [{ type: 'tableRow', children: [{ type: 'tableCell', children: cell.children }] }] });
  return line.split(/\r?\n/)[0].replace(/^\| ?/, '').replace(/ *\|$/, '');
}
function unchanged(source: SourceDocument, cell: Ast) {
  const original = cell._id ? source.originals.get(cell._id) : undefined;
  const baseline = cell._id ? source.baselines.get(cell._id) : undefined;
  return original && baseline && semantic({ ...baseline, align: null }) === semantic({ ...cell, align: null }) ? original : undefined;
}
export function cellSource(source: SourceDocument, original: Ast, cell: Ast) {
  const raw = source.raw(original), text = generated(source, cell);
  const children = original.children ?? [];
  if (!children.length) return `${raw.startsWith('|') ? '|' : ''} ${text} ${/.\|$/.test(raw) ? '|' : ''}`;
  const base = original.position!.start.offset;
  return raw.slice(0, children[0].position!.start.offset - base) + text + raw.slice(children.at(-1)!.position!.end.offset - base);
}

/** Everything between two pipes, spaces included. */
function segments(line: string) {
  const inner = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  return inner.split(/(?<!\\)\|/);
}

/**
 * Rebuild only the rows, columns and delimiter cells that changed. A table
 * that was padded into straight columns stays padded.
 */
export function renderTable(source: SourceDocument, original: Ast, before: Ast, after: Ast): string | undefined {
  const rows = original.children ?? [], base = before.children ?? [], next = after.children ?? [];
  if (!rows.length || rows.length !== base.length || !next.length || next.some(row => !row.children?.length)) return;
  const start = original.position!.start.offset, prefix = source.prefix(start);
  const lines = source.raw(original).split(/\r?\n/);
  if (lines.length !== rows.length + 1) return;
  const delimiter = lines[1].slice(lines[1].startsWith(prefix) ? prefix.length : 0);
  const header = rows[0].children ?? [];
  const cells = [segments(source.raw(rows[0])), segments(delimiter), ...rows.slice(1).map(row => segments(source.raw(row)))];
  const columns = next[0].children?.length ?? 0;
  // Which source column each new column came from.
  const origin = (next[0].children ?? []).map(cell => header.findIndex(old => !!cell._id && old._id === cell._id));
  const sameColumns = columns === header.length && origin.every((from, i) => from === i);

  const straight = [displayWidth, codeUnits].find(measure => cells.every(row => row.length === header.length)
    && header.every((_, c) => cells.every(row => measure(row[c]) === measure(cells[0][c]))));
  const measure = straight ?? codeUnits;
  const spaced = cells[0].every(cell => /^\s/.test(cell));
  const texts = next.map(row => (row.children ?? []).map(cell => {
    const old = unchanged(source, cell);
    return old ? content(source, old) : generated(source, cell);
  }));
  const widths = origin.map((from, c) => !straight ? 0
    : from >= 0 ? measure(cells[0][from]) : Math.max(5, ...texts.map(row => measure(row[c] ?? '') + (spaced ? 2 : 0))));
  const segment = (text: string, c: number) => {
    const value = spaced ? ` ${text} ` : text;
    const room = widths[c] - measure(value);
    if (room <= 0) return value;
    const align = after.align?.[c];
    if (align === 'right') return ' '.repeat(room) + value;
    if (align === 'center') return ' '.repeat(room >> 1) + value + ' '.repeat(room - (room >> 1));
    return value + ' '.repeat(room);
  };
  const first = source.raw(rows[0]).trim();
  const open = first.startsWith('|') ? '|' : '', close = /(?<!\\)\|$/.test(first) ? '|' : '';
  const line = (parts: string[]) => {
    const text = parts.join('|');
    // Without outer pipes an empty first or last cell would disappear.
    if (!open || !close) return parts[0].trim() && parts.at(-1)!.trim() ? (open + text + close).trim() : `|${text}|`;
    return open + text + close;
  };
  const index = new Map(base.map((row, i) => [row._id, i]));
  const result = next.map((row, r) => {
    const at = row._id ? index.get(row._id) : undefined;
    // The first row of a table is its header, wherever it came from.
    if (at !== undefined && sameColumns && semantic(base[at]) === semantic(row)) return source.raw(rows[at]);
    return line((row.children ?? []).map((cell, c) => {
      const old = unchanged(source, cell);
      const place = at !== undefined && old ? rows[at].children!.findIndex(n => n._id === cell._id) : -1;
      const own = place >= 0 ? cells[at! ? at! + 1 : 0][place] : undefined;
      return own !== undefined && (!straight || measure(own) === widths[c]) && place === origin[c] ? own : segment(texts[r][c], c);
    }));
  });
  const oldAlign = before.align ?? [];
  const rule = sameColumns && semantic({ type: 'x', a: oldAlign }) === semantic({ type: 'x', a: after.align ?? [] }) ? delimiter
    : line(origin.map((from, c) => {
      const align = after.align?.[c] ?? null;
      if (from >= 0 && (oldAlign[from] ?? null) === align) return cells[1][from];
      const pad = spaced && /^\s/.test(cells[1][0] ?? ' ') ? 1 : 0;
      const room = Math.max(3, (from >= 0 ? measure(cells[1][from]) : widths[c] || 5) - 2 * pad);
      const left = align === 'left' || align === 'center' ? ':' : '', right = align === 'right' || align === 'center' ? ':' : '';
      return ' '.repeat(pad) + left + '-'.repeat(room - left.length - right.length) + right + ' '.repeat(pad);
    }));
  result.splice(1, 0, rule);
  return result.join(source.eol + prefix);
}
