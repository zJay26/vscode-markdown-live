import type { EditorView } from '@milkdown/kit/prose/view';
import { Slice, Fragment, type Node as PMNode } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import { selectedRect, isInTable } from 'prosemirror-tables';
import { SourceDocument } from '../core/markdown';
import { schema, fromSource } from '../core/schema';

export type PasteMode = 'pasteTable' | 'pasteMarkdown' | 'pastePlain' | 'auto';
const maxCells = 50_000;
function clearIds(node: PMNode): PMNode {
  if (node.isText) return node;
  const children: PMNode[] = []; node.forEach(c => children.push(clearIds(c)));
  return node.type.create({ ...node.attrs, ...(Object.hasOwn(node.attrs, 'sid') ? { sid: null } : {}) }, children, node.marks);
}

// Parse spreadsheet quoting (including embedded tabs and escaped quotes). GFM
// cannot express multi-line cells, so fail visibly instead of discarding data.
export function parseGrid(text: string): string[][] {
  const rows: string[][] = [[]];
  let field = '', quoted = false, count = 0;
  text = text.replace(/\r\n?/g,'\n').replace(/\n$/, '');
  for (let i=0; i<=text.length; i++) {
    const c = text[i];
    if (c === '"' && quoted) {
      if (text[i+1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === undefined || (!quoted && (c === '\n' || c === '\t'))) {
      if (quoted || field.includes('\n')) throw new Error('此表格包含多行单元格，请先整理换行。');
      if (++count > maxCells) throw new Error('表格过大，请分批粘贴。');
      rows.at(-1)!.push(field); field = '';
      if (c === '\n') rows.push([]);
    } else field += c;
  }
  return rows;
}

function htmlGrid(html: string) {
  if (!/<table[\s>]/i.test(html)) return;
  const root = document.createElement('template');
  root.innerHTML = html;
  const table = root.content.querySelector('table');
  if (!table || table.querySelector('table') || root.content.textContent?.trim() !== table.textContent?.trim()) return;
  if (table.querySelector('[colspan]:not([colspan="1"]),[rowspan]:not([rowspan="1"])')) return;
  return Array.from(table.rows, row => Array.from(row.cells, cell => cell.textContent?.trim() ?? ''));
}

function insertGrid(view: EditorView, grid: string[][]) {
  const state = view.state;
  const rect = isInTable(state) ? selectedRect(state) : null;
  const {table, left, top} = rect ?? {table:null,left:0,top:0};
  const width = Math.max(table?.firstChild?.childCount ?? 0, left + grid.reduce((n,row)=>Math.max(n,row.length),0));
  const height = Math.max(table?.childCount ?? 0, top + grid.length);
  if (!height || !width || width*height > maxCells) throw new Error('表格过大，请分批粘贴。');
  const rows: PMNode[] = [];
  for (let r=0; r<height; r++) {
    const old = table?.maybeChild(r);
    const cells: PMNode[] = [];
    for (let c=0; c<width; c++) {
      const value = grid[r-top]?.[c-left], prev = old?.maybeChild(c);
      if (prev && value === undefined) { cells.push(prev); continue; }
      const paragraph = schema.nodes.paragraph.create(null, value ? schema.text(value) : undefined);
      cells.push(schema.nodes[r ? 'table_cell':'table_header'].create(prev?.attrs ?? {align:table?.firstChild?.maybeChild(c)?.attrs.align ?? null}, paragraph));
    }
    rows.push(schema.nodes.table_row.create(old?.attrs, cells));
  }
  const updated = schema.nodes.table.create(table?.attrs, rows);
  const tr = state.tr;
  if (rect && table) {
    tr.replaceWith(rect.tableStart-1,rect.tableStart-1+table.nodeSize,updated);
    let start = rect.tableStart + 3;
    for (let i=0; i<top; i++) start += rows[i].nodeSize;
    for (let j=0; j<left; j++) start += rows[top].child(j).nodeSize;
    tr.setSelection(TextSelection.near(tr.doc.resolve(start)));
  } else tr.replaceSelectionWith(updated);
  view.dispatch(tr.scrollIntoView());
}

export function paste(view: EditorView, plain: string, html = '', mode: PasteMode = 'auto'): boolean {
  const {state} = view;
  if (!plain && !html) return false;
  if (state.selection.$from.parent.type.spec.code) {
    if (mode === 'auto') return false;
    view.dispatch(state.tr.insertText(plain)); return true;
  }
  if (mode === 'pastePlain') {
    const lines = plain.replace(/\r\n?/g,'\n').split('\n');
    if (lines.length===1) view.dispatch(state.tr.insertText(plain));
    else if (isInTable(state)) throw new Error('Markdown 表格不支持单元格内硬换行。');
    else {
      const blocks = lines.map(line=>schema.nodes.paragraph.create(null, line ? schema.text(line) : undefined));
      view.dispatch(state.tr.replaceSelection(Slice.maxOpen(Fragment.fromArray(blocks))).scrollIntoView());
    }
    return true;
  }
  // A link copied onto selected words turns them into the link.
  const url = plain.trim(), { $from, $to, empty } = state.selection;
  if (mode === 'auto' && !empty && /^(?:https?:\/\/|mailto:)[^\s<>]+$/i.test(url) && $from.sameParent($to) && $from.parent.inlineContent
      && state.doc.textBetween($from.pos, $to.pos).trim() && !/^\S+:\/\/\S+$/.test(state.doc.textBetween($from.pos, $to.pos).trim())) {
    view.dispatch(state.tr.removeMark($from.pos, $to.pos, schema.marks.link).addMark($from.pos, $to.pos, schema.marks.link.create({ href: url })));
    return true;
  }
  if (mode === 'auto' && html.includes('data-pm-slice')) return false;
  // Tab-indented prose and pasted code are not necessarily a spreadsheet.
  const lines = plain.trimEnd().split(/\r?\n/);
  const looksLikeGrid = isInTable(state) || (lines.length > 1 && lines.every(line => line.includes('\t')) && !lines.every(line => line.startsWith('\t')));
  if (mode === 'pasteTable' || (mode === 'auto' && plain.includes('\t') && looksLikeGrid && !/^\s*(?:~~~|```)/m.test(plain))) {
    insertGrid(view,parseGrid(plain)); return true;
  }
  if (mode === 'auto' && html) {
    const grid = htmlGrid(html);
    if (!grid?.length) return false;
    insertGrid(view,grid); return true;
  }
  if (mode === 'auto' && !/(^#{1,6} |\r?\n\r?\n|^(?:```|~~~|[-*+] |\d+[.)] |>\s|\$\$)|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|^\s*\|.+\|\s*$)/m.test(plain)) return false;
  const parsed = clearIds(fromSource(new SourceDocument(plain)));
  if (parsed.childCount===1 && parsed.firstChild?.type===schema.nodes.paragraph) {
    view.dispatch(state.tr.replaceSelection(new Slice(parsed.firstChild.content,0,0)).scrollIntoView());
  } else view.dispatch(state.tr.replaceSelection(new Slice(parsed.content,0,0)).scrollIntoView());
  return true;
}
