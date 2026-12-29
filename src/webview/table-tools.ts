import type { Node as PMNode } from '@milkdown/kit/prose/model';
import { Plugin, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView, ViewMutationRecord } from '@milkdown/kit/prose/view';
import {
  CellSelection, TableView, deleteCellSelection, isInTable, moveTableRow,
  moveTableColumn, selectedRect, type TableRect,
} from 'prosemirror-tables';
import { onLanguageChange, t } from './i18n';
import './table-tools.css';

const MIN_WIDTH = 48;
const tableViews = new WeakMap<HTMLElement, DisplayTable>();

/**
 * Markdown has no place for column widths. Keep them on the view only so
 * resizing never creates a document transaction, changes undo or dirties Git.
 */
class DisplayTable extends TableView {
  private widths = new Map<number, number>();
  private cancelDrag?: () => void;
  constructor(node: PMNode, view: EditorView) {
    super(node, MIN_WIDTH);
    tableViews.set(this.dom, this);
    const edge = (e: MouseEvent) => {
      const cell = (e.target as Element).closest<HTMLTableCellElement>('td,th');
      if (!cell || !view.editable || cell.closest('table') !== this.table) return;
      const box = cell.getBoundingClientRect();
      if (Math.abs(e.clientX - box.right) < 5) return cell;
      if (Math.abs(e.clientX - box.left) < 5 && cell.cellIndex > 0)
        return cell.previousElementSibling as HTMLTableCellElement;
    };
    this.dom.addEventListener('mousemove', e => {
      const resize = !!edge(e);
      if (this.dom.classList.contains('sizing-column') !== resize)
        this.dom.classList.toggle('sizing-column', resize);
    });
    this.dom.addEventListener('mouseleave', () => this.dom.classList.remove('sizing-column'));
    this.dom.addEventListener('mousedown', e => {
      if (e.button !== 0 || this.cancelDrag) return;
      const cell = edge(e);
      if (!cell) return;
      e.preventDefault(); e.stopPropagation();
      const column = cell.cellIndex, initial = cell.offsetWidth;
      const scale = cell.getBoundingClientRect().width / initial || 1;
      const drag = (event: MouseEvent) => {
        const width = Math.round(initial + (event.clientX - e.clientX) / scale);
        this.widths.set(column, Math.max(MIN_WIDTH, Math.min(width, 2400)));
        this.paint();
      };
      const stop = () => {
        window.removeEventListener('mousemove', drag);
        window.removeEventListener('mouseup', stop);
        window.removeEventListener('blur', stop);
        this.cancelDrag = undefined;
      };
      this.cancelDrag = stop;
      window.addEventListener('mousemove', drag);
      window.addEventListener('mouseup', stop);
      window.addEventListener('blur', stop);
    });
  }
  private paint() {
    let min = 0;
    Array.from(this.colgroup.children).forEach((col, i) => {
      const width = this.widths.get(i);
      (col as HTMLElement).style.width = width ? width + 'px' : '';
      min += width ?? MIN_WIDTH;
    });
    this.table.style.minWidth = min + 'px';
    this.table.style.width = this.widths.size === this.colgroup.childElementCount ? min + 'px' : '';
  }
  reset() { this.widths.clear(); this.paint(); }
  update(node: PMNode) {
    if (node.type !== this.node.type) return false;
    if (node.firstChild?.childCount !== this.node.firstChild?.childCount) {
      this.cancelDrag?.();
      this.widths.clear();
    }
    if (!super.update(node)) return false;
    if (this.widths.size) this.paint();
    return true;
  }
  ignoreMutation(record: ViewMutationRecord) {
    return (record.type === 'attributes' && record.target === this.dom) || super.ignoreMutation(record);
  }
  destroy() { this.cancelDrag?.(); tableViews.delete(this.dom); }
}

const actions = [
  ['select-row', '选择整行'], ['select-col', '选择整列'],
  ['row-up', '上移行'], ['row-down', '下移行'],
  ['col-left', '左移列'], ['col-right', '右移列'],
  ['select-all', '选择整表'], ['copy-tsv', '复制 TSV'],
  ['reset-width', '重置列宽'], ['clear', '清空选中']
] as const;
type Action = typeof actions[number][0];

function allowed(action: Action, rect: TableRect, state: EditorState) {
  const { left, right, top, bottom, map } = rect;
  switch (action) {
    case 'row-up': return bottom === top + 1 && top > 1;
    case 'row-down': return bottom === top + 1 && top > 0 && bottom < map.height;
    case 'col-left': return right === left + 1 && left > 0;
    case 'col-right': return right === left + 1 && right < map.width;
    case 'clear': return state.selection instanceof CellSelection;
    default: return true;
  }
}

function cellText(cell: PMNode) {
  const value = cell.textBetween(0, cell.content.size, ' ', n => {
    if (n.type.name === 'inline_math') return '$' + n.attrs.value + '$';
    if (n.type.name === 'footnote_ref') return '[^' + n.attrs.identifier + ']';
    return n.attrs.alt || n.attrs.raw || ' ';
  });
  return /["\t\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}
export function tableTSV(rect: TableRect) {
  const { map, top, bottom, left, right, table } = rect;
  const rows: string[] = [];
  for (let r = top; r < bottom; r++) {
    const cells: string[] = [];
    for (let c = left; c < right; c++) cells.push(cellText(table.nodeAt(map.map[r * map.width + c])!));
    rows.push(cells.join('\t'));
  }
  return rows.join('\n');
}

function execute(action: Action, view: EditorView, copy: (text: string) => void) {
  const { state, dispatch } = view;
  if (!view.editable || !isInTable(state)) return;
  const rect = selectedRect(state);
  if (!allowed(action, rect, state)) return;
  const { top, bottom, left, right, map, tableStart } = rect;
  if (action === 'copy-tsv') copy(tableTSV(rect));
  else if (action === 'clear') deleteCellSelection(state, dispatch);
  else if (action === 'reset-width') {
    const dom = view.nodeDOM(tableStart - 1);
    if (dom instanceof HTMLElement) tableViews.get(dom)?.reset();
  } else if (action === 'row-up' || action === 'row-down') {
    moveTableRow({ from: top, to: top + (action === 'row-up' ? -1 : 1) })(state, dispatch);
  } else if (action === 'col-left' || action === 'col-right') {
    moveTableColumn({ from: left, to: left + (action === 'col-left' ? -1 : 1) })(state, dispatch);
  } else {
    const row = action === 'select-row', col = action === 'select-col';
    const cell = (r: number, c: number) => tableStart + map.map[r * map.width + c];
    const anchor = cell(row ? top : 0, col ? left : 0);
    const head = cell((row ? bottom : map.height) - 1, (col ? right : map.width) - 1);
    dispatch(state.tr.setSelection(CellSelection.create(state.doc, anchor, head)));
  }
  view.focus();
}

export function tableTools(copy: (text: string) => void) {
  return new Plugin({
    props: {
      nodeViews: { table: (n, view) => new DisplayTable(n, view) },
      handleKeyDown(view, e) {
        if (!view.editable || e.isComposing || !(view.state.selection instanceof CellSelection)) return false;
        if (e.key === 'Delete' || e.key === 'Backspace') return deleteCellSelection(view.state, view.dispatch);
        return false;
      },
    },
    view(view) {
      const tools = document.getElementById('table-tools')!;
      const more = document.createElement('button');
      const menu = document.createElement('div');
      menu.id = 'table-actions'; menu.popover = 'auto';
      more.id = 'table-more'; more.textContent = '•••';
      const refresh = () => {
        more.setAttribute('aria-label', more.title = t('表格操作'));
        if (menu.matches(':popover-open')) menu.hidePopover();
      };
      refresh();
      const unsubscribe = onLanguageChange(refresh);
      more.setAttribute('aria-controls', menu.id);
      more.setAttribute('aria-expanded', 'false');
      more.popoverTargetElement = menu;
      more.onmousedown = e => e.preventDefault();
      menu.onkeydown = e => {
        if (e.key !== 'Escape') return;
        e.preventDefault(); e.stopPropagation();
        menu.hidePopover();
        view.focus();
      };
      more.onclick = e => {
        e.preventDefault();
        if (menu.matches(':popover-open')) { menu.hidePopover(); return; }
        if (!view.editable || !isInTable(view.state)) return;
        const rect = selectedRect(view.state);
        menu.replaceChildren();
        for (const [action, label] of actions) {
          const button = document.createElement('button');
          button.textContent = t(label);
          button.dataset.tableAction = action;
          button.disabled = !allowed(action, rect, view.state);
          button.onmousedown = e => e.preventDefault();
          button.onclick = () => { menu.hidePopover(); execute(action, view, copy); };
          menu.append(button);
        }
        menu.showPopover();
        const box = more.getBoundingClientRect();
        menu.style.left = Math.max(6, Math.min(box.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 6)) + 'px';
        menu.style.top = Math.max(6, box.top - menu.offsetHeight - 12) + 'px';
        menu.querySelector('button')?.focus();
      };
      menu.ontoggle = () => more.setAttribute('aria-expanded', String(menu.matches(':popover-open')));
      tools.insertBefore(more, tools.querySelector('[data-action="table-delete"]'));
      document.body.append(menu);
      return {
        update(view, previous) {
          if (menu.matches(':popover-open') && (view.state.doc !== previous.doc || !view.state.selection.eq(previous.selection)))
            menu.hidePopover();
        },
        destroy() { unsubscribe(); more.remove(); menu.remove(); }
      };
    }
  });
}
