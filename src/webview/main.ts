import { searchHighlight } from './search-highlight';
import { tableTools } from './table-tools';
import { EditorState, Plugin, PluginKey, TextSelection, NodeSelection, type Transaction } from '@milkdown/kit/prose/state';
import { EditorView, Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { ImageResources } from './images';
import { paste, type PasteMode } from './paste';
import { t, setLanguage } from './i18n';
import { keymap } from '@milkdown/kit/prose/keymap';
import { baseKeymap, toggleMark, setBlockType, wrapIn, lift, chainCommands, exitCode } from '@milkdown/kit/prose/commands';
import { wrapInList, liftListItem, sinkListItem } from '@milkdown/kit/prose/schema-list';
import { inputRules, wrappingInputRule, textblockTypeInputRule } from '@milkdown/kit/prose/inputrules';
import { gapCursor } from '@milkdown/kit/prose/gapcursor';
import { dropCursor } from '@milkdown/kit/prose/dropcursor';
import { CellSelection, tableEditing, goToNextCell, addRowAfter, addColumnAfter, deleteRow, deleteColumn, deleteTable, isInTable } from 'prosemirror-tables';
import type { EditorView as CMView } from '@codemirror/view';
import { SourceDocument } from '../core/markdown';
import { schema, fromSource } from '../core/schema';
import { searchDocument, pickMatchIndex, type SearchOptions, type SearchMatch } from '../core/search';
import { documentInfo, textMetrics } from '../core/document-info';
import { editorShell } from './shell';
import { minimalEdit, rebaseThrough, applyEdits, type Edit, type HostMessage, type Settings } from '../shared/protocol';
import { send, listen, isStandalone, saveState, loadState, testDocument, testExternal } from './bridge';
import { FormulaView, CodeView, ImageView, sourceEditor, type ViewActions } from './nodeviews';
import { HtmlView, detailsPlugin, unfoldAt } from './html-view';
import { annotate, annotationPlugin, paintChanges, problemsIn } from './annotations';
import { copyBlock, deleteBlock, moveBlock, newListItem, toggleInline } from './block-commands';
import { nextTheme, setTheme } from './appearance';
import { snapshotFor, snapshotEdits, trackEdit, isPlainTextEdit, pmToSource, sourceToPm } from '../core/snapshot';
import { markdownRule, replaceRange, replaceRanges } from './formatting';
import { codeHighlight } from './code-highlight';
import { Operations, mapOffset } from './operations';
import 'katex/dist/katex.min.css';
import './style.css';
import './workspace.css';
import './pandoc.css';

document.querySelector('#app')!.innerHTML = editorShell;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
let view: EditorView;
let source: SourceDocument;
let confirmed = '', version = 0;
let inFlight: { id: string; text: string } | undefined;
let pendingRemote: Extract<HostMessage, { type: 'document' }> | undefined;
let conflictDraft: string | undefined;
let acceptAfterRecovery: string | undefined;
let composing = false;
let serial = 0;
let local: { panel: HTMLElement; cm: CMView; pos: number; size: number; prefix: string; suffix: string; text: string; selection: number } | undefined;
const operations = new Operations();
let raf = 0, noticeTimer: ReturnType<typeof setTimeout>;
let settings: Settings;
const pendingImages = new Map<string, number>();
const images = new ImageResources();
let currentMatch = -1;
let findStartPos = 0;
let searchComposing = false;
let suppressBubble = false;
let headingSignature = '', lastOutlineFilter = '';
let outlineDoc: typeof view.state.doc | undefined;
let fileDirty = false;
let focusMode = false;
let userLocked = false;
let annotations: Extract<HostMessage, { type: 'annotations' }> | undefined;
let gutterStale = true;
let contentZoom = 100;
let wheelZoomDelta = 0, lastZoomWheel = 0;
let activeHeading: HTMLElement | undefined;
let scrollFrame = 0;
let scrollSaveTimer: ReturnType<typeof setTimeout>;

let searchCache: { doc: typeof view.state.doc; query: string; key: string; result: SearchMatch[] } | undefined;
const searchOptions: SearchOptions = { caseSensitive: false, wholeWord: false, includeCode: true };
const localKey = new PluginKey('local-source');
const findKey = new PluginKey('find');

function snapshot() { return snapshotFor(source, view.state.doc); }
function currentText(): string {
  return local ? local.prefix + local.text + local.suffix : snapshot().text;
}
function english() { return settings?.language === 'en'; }
function notify(message: string) { $('notice').textContent = t(message); $('notice').hidden = false; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => $('notice').hidden = true, 6000); }
function status(value: string) { $('sync-state').textContent = t(value); $('sync-state').dataset.state = value === '未保存' ? 'dirty' : value.includes('冲突') ? 'conflict' : value.endsWith('中') ? 'busy' : 'saved'; }
function idleStatus() { if (operations.importing) return status('保存图片中'); if (operations.history) return status('同步中'); status(isStandalone ? fileDirty ? '仅本次预览' : '预览已保存' : fileDirty ? '未保存' : '已保存'); }
function locked() { return userLocked || !!settings?.readOnly; }
const editable = () => !local && conflictDraft === undefined && !locked();
function persistUI() { saveState({ ui: { outline: !$('outline').hidden, focus: focusMode, zoom: contentZoom, locked: userLocked }, scroll: $('canvas').scrollTop }); }
function sizeZoomedContent() {
  $('editor-viewport').style.height = `${$('editor').getBoundingClientRect().height}px`;
}
function setContentZoom(value: unknown, pointer?: { x: number; y: number }) {
  const next = typeof value === 'number' && Number.isFinite(value) ? Math.max(50, Math.min(200, Math.round(value))) : 100;
  const canvas = $('canvas'), editor = $('editor'), bounds = canvas.getBoundingClientRect();
  const x = pointer?.x ?? (bounds.left + bounds.right) / 2;
  const y = pointer?.y ?? (bounds.top + bounds.bottom) / 2;
  const target = document.elementFromPoint(x, y);
  const anchor = target && editor.contains(target) ? target : editor;
  const before = anchor.getBoundingClientRect();
  const fraction = before.height ? Math.max(0, Math.min(1, (y - before.top) / before.height)) : 0;
  // Older VS Code disables Chromium's standardized CSS zoom coordinates.
  // A transform keeps mouse hit testing, selections and editor geometry aligned.
  $('editor-viewport').style.setProperty('--content-scale', String(next / 100));
  sizeZoomedContent();
  const after = anchor.getBoundingClientRect();
  canvas.scrollTop += after.top + fraction * after.height - (before.top + fraction * before.height);
  contentZoom = next;
  const control = $('content-zoom'); control.textContent = `${next}%`;
  control.setAttribute('aria-label', english() ? `Content zoom ${next}%, click to reset to 100%` : `内容缩放 ${next}%，点击恢复 100%`);
  persistUI(); scheduleUI();
}
function setFocusMode(enabled: boolean) {
  focusMode = enabled; document.body.classList.toggle('focus-mode', enabled);
  document.querySelector('[data-action="focus"]')!.setAttribute('aria-pressed', String(enabled));
  persistUI(); scheduleUI();
}
function updateMode() {
  const button = $('mode-label'), on = locked();
  document.body.classList.toggle('locked', on);
  button.textContent = t(local ? '段落源码' : on ? '只读' : '直接编辑'); button.setAttribute('aria-pressed', String(on));
}
function setLocked(value: boolean) {
  if (settings.readOnly) { notify('此文件只读，无法编辑。'); return; }
  if (value && local) closeSource();
  userLocked = value; view.setProps({ editable }); updateMode(); persistUI(); scheduleUI();
}
function updateTheme() {
  const theme = settings.theme ?? 'auto', label = { auto: '跟随 VS Code', light: '浅色', dark: '深色' }[theme];
  setTheme(theme);
  $('theme-label').textContent = t(label);
  $('theme-toggle').title = t('主题') + t('：') + t(label); $('theme-toggle').setAttribute('aria-label', $('theme-toggle').title);
}
/** Host answers to one-off questions, matched by id. */
const questions = new Map<string, (reply: any) => void>();
function ask<T extends 'linkTargets' | 'rename'>(message: Omit<Extract<Parameters<typeof send>[0], { type: T }>, 'id'>): Promise<Extract<HostMessage, { type: T }>> {
  const id = `ask-${++serial}`;
  return new Promise(resolve => { questions.set(id, resolve); send({ ...message, id } as Parameters<typeof send>[0]); });
}
function showAnnotations() {
  // Offsets only fit the version they were computed for. The host sends new
  // ones after every edit, so an outdated message is simply skipped.
  if (!annotations || !view || local || composing || inFlight || conflictDraft !== undefined || annotations.version !== version || currentText() !== confirmed) return;
  const { changes, problems } = annotations; annotations = undefined;
  view.updateState(view.state.apply(annotate(view.state.tr, snapshot(), changes, problems)));
  gutterStale = true; scheduleUI();
}
function flush() {
  if (!view || composing || conflictDraft !== undefined) return;
  const latest = currentText();
  const checkpoint = operations.first;
  const text = checkpoint?.text ?? latest;
  if (inFlight || operations.history || latest !== confirmed || text !== confirmed) {
    // Preserve all later input, even an empty draft while reverting an in-flight edit.
    saveState({ draft: latest, base: confirmed.length < 65536 ? confirmed : undefined, pending: true, version, scroll: $('canvas').scrollTop });
  }
  if (inFlight || operations.history) return;
  if (text !== confirmed) {
    const edits = local || checkpoint ? minimalEdit(confirmed, text) : snapshotEdits(source, view.state.doc, confirmed);
    inFlight = { id: String(++serial), text };
    status('同步中');
    send({ type: 'edit', id: inFlight.id, version, edits });
    return;
  }
  if (latest === confirmed && loadState()?.draft !== undefined)
    saveState({ draft: undefined, base: undefined, pending: false, version });
  idleStatus();
  showAnnotations();
  while (operations.first?.text === confirmed) {
    const {type} = operations.shift()!;
    if (type === 'save') status('保存中');
    else if (settings.historyAck) {
      operations.history = { id: String(++serial), text: confirmed };
      status('同步中');
      send({type, id: operations.history.id});
      return;
    }
    send({type});
  }
  if (operations.first || latest !== confirmed) flush();
}
function afterSync(type: 'undo' | 'redo' | 'save') {
  if (conflictDraft !== undefined) { notify('请先比较并处理文档冲突。'); return; }
  operations.push(type, currentText()); flush();
}
function history(redo: boolean) { if (local) closeSource(); afterSync(redo ? 'redo' : 'undo'); }
function uniqueIds(tr: Transaction) {
  const seen = new Set<string>();
  tr.doc.descendants((n, pos) => { if (n.attrs.sid) { if (seen.has(n.attrs.sid)) tr.setNodeMarkup(pos, undefined, { ...n.attrs, sid: null }); else seen.add(n.attrs.sid); } });
}
function dispatch(tr: Transaction) {
  if ((conflictDraft !== undefined || locked()) && tr.docChanged) return;
  if (tr.docChanged && !isPlainTextEdit(tr)) uniqueIds(tr);
  const fromFind = !!tr.getMeta(findKey);
  const prevActiveFrom = !fromFind && tr.docChanged && !$('find-bar').hidden && currentMatch >= 0
    ? docMatches(view.state.doc)[currentMatch]?.from
    : undefined;
  const nextState = view.state.apply(tr);
  if (tr.docChanged) trackEdit(source, tr, nextState.doc);
  if (!fromFind) {
    if (tr.docChanged && !$('find-bar').hidden) {
      const nextAll = docMatches(nextState.doc);
      if (!nextAll.length) currentMatch = -1;
      else if (prevActiveFrom !== undefined) currentMatch = pickMatchIndex(nextAll, tr.mapping.map(prevActiveFrom), true);
      else currentMatch = pickMatchIndex(nextAll, nextState.selection.from, true);
    }
    if (tr.selectionSet || tr.docChanged) {
      suppressBubble = false;
      findStartPos = nextState.selection.from;
    }
  }
  view.updateState(nextState);
  mapImagePositions(tr);
  if (tr.docChanged) { gutterStale = true; flush(); }
  scheduleUI();
  if (!composing && !local && view.state.selection.$from.parent.textContent === '/' && view.state.selection.$from.parent.type === schema.nodes.paragraph) showInsert(true);
}
function mapImagePositions(tr: Transaction) {
  if (!tr.docChanged) return;
  for (const [id, pos] of pendingImages) {
    const mapped = tr.mapping.mapResult(pos);
    if (mapped.deletedAcross) pendingImages.delete(id);
    else pendingImages.set(id, mapped.pos);
  }
}
function readDOMSelection() {
  if (!view || composing || local) return;
  const selection = window.getSelection();
  if (selection?.anchorNode && selection.focusNode && view.dom.contains(selection.anchorNode) && view.dom.contains(selection.focusNode)) {
    try {
      const anchor = view.posAtDOM(selection.anchorNode, selection.anchorOffset), head = view.posAtDOM(selection.focusNode, selection.focusOffset);
      if (anchor === view.state.selection.anchor && head === view.state.selection.head) return;
      const doc = view.state.doc, $anchor = doc.resolve(anchor), $head = doc.resolve(head);
      // A click can place a real text caret before Chromium's selectionchange
      // replaces an old node/gap selection. Keep native node selections intact.
      if (!(view.state.selection instanceof TextSelection) && !($anchor.parent.inlineContent && $head.parent.inlineContent)) return;
      view.dispatch(view.state.tr.setSelection(TextSelection.between($anchor, $head)));
    } catch { /* Separate node-view selections belong to their own editor. */ }
  }
}

function docMatches(doc = view.state.doc): SearchMatch[] {
  const query = $<HTMLInputElement>('search').value;
  if (!query) return [];
  const key = `${searchOptions.caseSensitive ? 1 : 0}:${searchOptions.wholeWord ? 1 : 0}:${searchOptions.includeCode ? 1 : 0}`;
  if (!searchCache || searchCache.doc !== doc || searchCache.query !== query || searchCache.key !== key) {
    searchCache = { doc, query, key, result: searchDocument(doc, query, searchOptions) };
  }
  return searchCache.result;
}
function plugins() {
  return [
    new Plugin({ key: localKey, props: { decorations: state => local ? DecorationSet.create(state.doc, [Decoration.node(local.pos, local.pos + local.size, { class: 'source-hidden' }), Decoration.widget(local.pos, local.panel, { key: 'source-panel', side: -1, stopEvent: () => true, ignoreSelection: true })]) : DecorationSet.empty } }),
    searchHighlight(findKey, doc => $('find-bar').hidden ? [] : docMatches(doc), () => currentMatch), codeHighlight(), annotationPlugin(), detailsPlugin(),
    keymap({
      'Mod-z': () => { history(false); return true; }, 'Mod-Shift-z': () => { history(true); return true; }, 'Mod-y': () => { history(true); return true; },
      'Mod-s': () => { afterSync('save'); return true; },
      'Mod-b': toggleInline('strong'), 'Mod-i': toggleInline('em'), 'Mod-`': toggleMark(schema.marks.code),
      'Mod-k': () => { void editLink(); return true; }, 'Mod-f': () => { action('find'); return true; }, 'Mod-h': () => { action('find-replace'); return true; },
      'Mod-Shift-f': () => { if (settings.focusShortcut === false) return false; action('focus'); return true; }, 'Mod-Shift-o': () => { action('outline'); return true; },
      'Mod-Shift-m': () => { openSource(); return true; },
      'Alt-ArrowUp': moveBlock(-1), 'Alt-ArrowDown': moveBlock(1), 'Shift-Alt-ArrowUp': copyBlock(-1), 'Shift-Alt-ArrowDown': copyBlock(1),
      'Mod-Shift-k': deleteBlock, 'F2': () => { action('rename'); return true; },
      'Enter': newListItem,
      'Shift-Enter': (state, dispatch) => { if (isInTable(state)) { notify('Markdown 表格不支持单元格内硬换行。'); return true; } dispatch?.(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView()); return true; },
      'Tab': chainCommands(goToNextCell(1), sinkListItem(schema.nodes.list_item), (state, dispatch) => { if (state.selection.$from.parent.type === schema.nodes.code_block) { dispatch?.(state.tr.insertText('  ')); return true; } return false; }),
      'Shift-Tab': chainCommands(goToNextCell(-1), liftListItem(schema.nodes.list_item)),
      'Mod-Enter': chainCommands(exitCode, (state, dispatch) => { const end = state.selection.$from.depth ? state.selection.$from.end(1) + 1 : state.doc.content.size; const tr = state.tr.insert(end, schema.nodes.paragraph.create()); dispatch?.(tr.setSelection(TextSelection.create(tr.doc,end+1)).scrollIntoView()); return true; }),
      'Mod-Alt-1': setBlockType(schema.nodes.heading,{level:1}), 'Mod-Alt-2': setBlockType(schema.nodes.heading,{level:2}), 'Mod-Alt-3': setBlockType(schema.nodes.heading,{level:3}),
      'Mod-Alt-4': setBlockType(schema.nodes.heading,{level:4}), 'Mod-Alt-5': setBlockType(schema.nodes.heading,{level:5}), 'Mod-Alt-6': setBlockType(schema.nodes.heading,{level:6}),
      'Escape': () => { if (!$('insert-menu').hidden) $('insert-menu').hidden = true; else if (!$('find-bar').hidden) action('close-find'); else if (focusMode) setFocusMode(false); $('bubble').hidden = true; if (local) closeSource(); return true; },
    }),
    inputRules({ rules: [
      textblockTypeInputRule(/^(#{1,6})\s$/, schema.nodes.heading, match => ({ level: match[1].length })),
      wrappingInputRule(/^\s*>\s$/, schema.nodes.blockquote),
      wrappingInputRule(/^\s*([-+*])\s$/, schema.nodes.bullet_list),
      wrappingInputRule(/^(\d+)\.\s$/, schema.nodes.ordered_list, match => ({ order: +match[1] })),
      textblockTypeInputRule(/^```([\w-]*)\s$/, schema.nodes.code_block, match => ({ language: match[1] })),
      markdownRule(/\*\*([^*]+)\*\*$/, 'strong'), markdownRule(/(?<!\*)\*([^*]+)\*$/, 'em'), markdownRule(/`([^`]+)`$/, 'code'),
      markdownRule(/~~([^~]+)~~$/, 'strike'),
    ] }),
    tableTools(actions.copy), keymap(baseKeymap), tableEditing(), gapCursor(), dropCursor(),
  ];
}
const actions: ViewActions = {
  image: pos => void editImage(pos), history,
  copy: text => send({ type: 'copy', text }),
  resolve: (path, image) => images.resolve(path, image),
};
// Capture nested source and formula editors as well as ordinary text input.
$('editor').addEventListener('compositionstart', () => { composing = true; }, true);
$('editor').addEventListener('compositionend', () => {
  composing = false;
  setTimeout(() => { if (!composing) { flush(); applyPendingRemote(); } }, 0);
}, true);
function initialize(text: string) {
  source = new SourceDocument(text); const doc = fromSource(source);
  view = new EditorView($('editor'), {
    state: EditorState.create({ schema, doc, plugins: plugins() }), dispatchTransaction: dispatch,
    attributes: { class: 'markdown-content', spellcheck: 'false', 'aria-label': t('Markdown 可视化编辑区'), role: 'textbox', 'aria-multiline': 'true' },
    editable,
    nodeViews: {
      math_block: (n, v, p) => new FormulaView(n, v, p, actions), inline_math: (n, v, p) => new FormulaView(n, v, p, actions),
      code_block: (n, v, p) => n.attrs.language === 'mermaid' ? new FormulaView(n, v, p, actions) : new CodeView(n, v, p, actions),
      image: (n, v, p) => new ImageView(n, v, p, actions),
      opaque: (n, v, p) => new HtmlView(n, v, p, actions.resolve), opaque_inline: (n, v, p) => new HtmlView(n, v, p, actions.resolve),
    },
    handleDOMEvents: {
      // VS Code opens every link that is clicked in a webview. In a document
      // that is being edited, a plain click has to place the caret instead.
      click: (_view, e) => {
        if (!(e.target as Element).closest?.('a')) return false;
        e.preventDefault(); e.stopPropagation(); $('insert-menu').hidden = true;
        return true;
      },
      paste: () => {
        // A paste can precede selectionchange, even after a completed click.
        // Resolve the native caret before PM parses the slice for a stale cell.
        // A rectangle has no equivalent native DOM selection.
        if (!(view.state.selection instanceof CellSelection)) readDOMSelection();
        return false;
      },
      keydown: (_view, e) => {
        // Native selectionchange is asynchronous in Chromium. Read the current
        // DOM selection before handling another rapid key to avoid using an old caret.
        readDOMSelection();
        if (e.isComposing || composing || e.keyCode === 229) return false;
        if (!$('insert-menu').hidden && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
          const buttons = [...$('insert-menu').querySelectorAll('button')]; const idx = buttons.findIndex(b => b === document.activeElement);
          if (e.key === 'Enter') (buttons[Math.max(0, idx)])?.click(); else buttons[(idx + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
          e.preventDefault(); return true;
        }
        return false;
      },
      // Commit the browser's final caret before a delayed selectionchange can
      // restore the previous state after a rapid sequence of navigation keys.
      keyup: (_view, e) => {
        if (e.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) readDOMSelection();
        return false;
      },
    },
    handleClick: (_view, pos, event) => {
      const target = event.target as HTMLElement;
      const back = target.closest<HTMLElement>('[data-footnote-back]');
      if (back) { const reference = [...view.dom.querySelectorAll<HTMLElement>('[data-footnote]')].find(n => n.dataset.footnote === back.dataset.footnoteBack); reference?.scrollIntoView({block:'center',behavior:'smooth'}); reference?.focus(); return true; }
      const note = target.closest<HTMLElement>('[data-footnote]');
      if (note) { const definition = document.getElementById(`fn-${note.dataset.footnote}`); definition?.scrollIntoView({ block: 'center', behavior: 'smooth' }); definition?.classList.add('visited-note'); setTimeout(() => definition?.classList.remove('visited-note'), 1800); return true; }
      const link = target.closest('a'); if (link && (event.ctrlKey || event.metaKey || locked())) { const href = link.getAttribute('href') ?? ''; if (href.startsWith('#')) navigateHeading(href.slice(1)); else send({ type: 'openLink', href }); return true; }
      const li = target.closest<HTMLElement>('li[data-checked]');
      if (li && event.clientX < li.getBoundingClientRect().left + 20) {
        const $pos = view.state.doc.resolve(pos); for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type === schema.nodes.list_item) { view.dispatch(view.state.tr.setNodeMarkup($pos.before(d), undefined, { ...$pos.node(d).attrs, checked: !$pos.node(d).attrs.checked })); return true; }
      }
      if (target.closest('.opaque,.opaque-inline')) { openSource(pos); return true; }
      return false;
    },
    handlePaste: (_view, event) => {
      const files = [...(event.clipboardData?.files ?? [])].filter(f => f.type.startsWith('image/'));
      if (files.length) { event.preventDefault(); void importImages(files); return true; }
      return pasteContent(event.clipboardData?.getData('text/plain') ?? '', event.clipboardData?.getData('text/html') ?? '');
    },
    handleDrop: (_view, event) => {
      const files = [...(event.dataTransfer?.files ?? [])].filter(f => f.type.startsWith('image/'));
      if (!files.length) return false;
      const p = view.posAtCoords({ left: event.clientX, top: event.clientY }); if (p) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(p.pos))));
      event.preventDefault(); void importImages(files); return true;
    },
  });
  if (import.meta.env.DEV) window.markdownLiveTest = { getText: currentText, getConfirmed: () => confirmed, setDocument: testDocument, external: testExternal, view, source: () => source, flush };
  scheduleUI();
}
function pasteContent(text: string, html = '', mode: PasteMode = 'auto') {
  if (local || composing || conflictDraft !== undefined) {
    notify('请先返回正文，再执行粘贴。');
    return true;
  }
  try { return paste(view, text, html, mode); }
  catch (error) {
    notify(error instanceof Error ? error.message : '无法粘贴，请检查剪贴板内容。');
    return true;
  }
}
function updateDocument(text: string, selection?: number, changes?: Edit[][]) {
  const scroll = $('canvas').scrollTop;
  const before = snapshot();
  const oldSelection = view.state.selection;
  const mapping = changes ?? [minimalEdit(before.text, text)];
  source = new SourceDocument(text); const doc = fromSource(source);
  const start = view.state.doc.content.findDiffStart(doc.content);
  let tr = view.state.tr;
  if (start !== null) {
    const ends = view.state.doc.content.findDiffEnd(doc.content)!;
    let a = ends.a, b = ends.b; const overlap = start - Math.min(a, b); if (overlap > 0) { a += overlap; b += overlap; }
    try { tr = tr.replace(start, a, doc.slice(start, b)); } catch { /* Rebuild below if the slice does not fit. */ }
    if (!tr.doc.eq(doc)) tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content);
    const after = snapshotFor(source, tr.doc);
    const moved = (pos: number) => sourceToPm(after, mapOffset(pmToSource(before, pos), mapping));
    if (selection !== undefined) tr.setSelection(TextSelection.near(tr.doc.resolve(sourceToPm(after, selection))));
    else {
      const a = moved(oldSelection.anchor), b = moved(oldSelection.head);
      tr.setSelection(TextSelection.between(tr.doc.resolve(a), tr.doc.resolve(b)));
    }
    for (const [id, pos] of pendingImages) {
      let offset = pmToSource(before, pos), deleted = false;
      for (const batch of mapping) {
        if (batch.some(e => e.from < offset && e.to > offset)) { deleted = true; break; }
        offset = mapOffset(offset, [batch]);
      }
      if (deleted) pendingImages.delete(id);
      else pendingImages.set(id, sourceToPm(after, offset));
    }
  }
  const nextState = view.state.apply(tr);
  if (!$('find-bar').hidden) {
    const all = docMatches(nextState.doc);
    currentMatch = all.length ? Math.min(Math.max(0, currentMatch), all.length - 1) : -1;
  }
  view.updateState(nextState); $('canvas').scrollTop = scroll; scheduleUI();
}
function setConflict(draft: string, reason: string) {
  if (local) closeSource(false);
  operations.clear(); acceptAfterRecovery = undefined;
  conflictDraft = draft; $('conflict').hidden = false; $('conflict-reason').textContent = t(reason); status('待处理冲突');
  saveState({ draft, base: confirmed, pending: true, version }); view.setProps({ editable: () => false });
}
function reconcile(before: string, latest: string, changes?: Edit[][]) {
  if (before === confirmed) return;
  const edits = latest === before ? [] : changes ? rebaseThrough(minimalEdit(before, latest), changes) : null;
  if (!edits || !operations.map(before, confirmed, changes)) {
    setConflict(latest, '修改范围重叠或无法安全定位，草稿已保留。'); return;
  }
  if (local) closeSource(false);
  updateDocument(applyEdits(confirmed, edits), undefined, edits.length ? undefined : changes);
}
function receive(message: HostMessage) {
  if (!message || typeof message !== 'object') return;
  if (message.type === 'requestSource') { if (view) action('native'); return; }
  if (message.type === 'command') {
    if (!view) return;
    if (message.action === 'pastePlain' || message.action === 'pasteMarkdown' || message.action === 'pasteTable') {
      if (!(view.state.selection instanceof CellSelection)) readDOMSelection();
      pasteContent(message.text ?? '', '', message.action); view.focus(); return;
    }
    const commands: Record<string,string> = { sourceBlock:'source', copyMarkdown:'copy-markdown' };
    action(commands[message.action] ?? message.action); return;
  }
  if (message.type === 'document') {
    if (view && message.version < version) return;
    fileDirty = message.dirty;
    const languageChanged = settings?.language !== message.settings.language;
    settings = message.settings;
    setLanguage(settings.language ?? 'zh', settings.focusShortcut !== false);
    if (view && languageChanged) {
      view.dom.setAttribute('aria-label', t('Markdown 可视化编辑区'));
      if (conflictDraft !== undefined) status('待处理冲突');
      else if (inFlight) status('同步中');
      else idleStatus();
      outlineDoc = undefined; headingSignature = ''; scheduleUI();
    }
    images.configure(settings.remoteImages, view?.dom);
    document.documentElement.style.setProperty('--body-size', `${settings.fontSize}px`); document.documentElement.style.setProperty('--body-leading', `${settings.lineHeight}`); document.documentElement.style.setProperty('--content-width', `${settings.contentWidth}px`); 
    updateTheme(); updateMode();
    document.body.classList.toggle('no-toolbar', settings.toolbar === false);
    // Applies a change of file permissions to an open editor.
    if (view && view.editable !== editable()) view.setProps({ editable });
    if (!view) {
      confirmed = message.text; version = message.version; initialize(message.text); idleStatus();
      const recovered = loadState();
      if (typeof recovered?.draft === 'string' && (recovered.pending || recovered.draft !== recovered.base) && recovered.draft !== confirmed) setConflict(recovered.draft, '发现重载前未同步的编辑，可先比较并恢复。');
      else if (recovered?.draft !== undefined) saveState({ draft: undefined, base: undefined, pending: false, version });
      $('outline').hidden = !recovered?.ui?.outline;
      document.querySelector('[data-action="outline"]')!.setAttribute('aria-expanded', String(!$('outline').hidden));
      setContentZoom(recovered?.ui?.zoom);
      if (recovered?.ui?.focus) setFocusMode(true);
      if (recovered?.ui?.locked && !settings.readOnly) setLocked(true);
      $('canvas').scrollTop = Number.isFinite(recovered?.scroll) ? Math.max(0, recovered.scroll) : 0;
      persistUI(); return;
    }
    if (inFlight || composing || operations.history) {
      if (!pendingRemote || message.version >= pendingRemote.version) {
        if (pendingRemote?.changes && message.baseVersion === pendingRemote.version && message.changes)
          pendingRemote = { ...message, baseVersion: pendingRemote.baseVersion, changes: [...pendingRemote.changes, ...message.changes] };
        else if (pendingRemote?.version !== message.version || message.changes) pendingRemote = message;
        else pendingRemote = {...pendingRemote, dirty:message.dirty};
      }
      return;
    }
    const old = confirmed, priorVersion = version;
    confirmed = message.text; version = message.version;
    if (conflictDraft !== undefined) return;
    if (old === confirmed) { idleStatus(); return; }
    reconcile(old, currentText(), message.baseVersion === priorVersion ? message.changes : undefined);
    flush();
  } else if (message.type === 'ack') {
    if (!inFlight || message.id !== inFlight.id) return;
    fileDirty = message.dirty;
    const sent = inFlight; inFlight = undefined;
    confirmed = message.text ?? sent.text; version = message.version;
    reconcile(sent.text, currentText(), message.changes);
    applyPendingRemote(); flush();
  } else if (message.type === 'historyDone') {
    const pending = operations.history;
    if (!pending || message.id !== pending.id) return;
    operations.history = undefined;
    const latest = currentText();
    const prior = version;
    confirmed = message.text; version = message.version; fileDirty = message.dirty;
    const actual = pendingRemote?.version === version && pendingRemote.baseVersion === prior
      ? pendingRemote.changes : undefined;
    // For old hosts without a document event, only map a single undo boundary.
    const changes = !pendingRemote && version === prior + 1 ? [minimalEdit(pending.text, confirmed)] : actual;
    reconcile(pending.text, latest, changes);
    applyPendingRemote(); flush();
  } else if (message.type === 'conflict') {
    if (inFlight?.id !== message.id) return;
    const draft = currentText(); inFlight = undefined; confirmed = message.text; version = message.version;
    fileDirty = message.dirty; setConflict(draft, message.reason);
    applyPendingRemote();
  } else if (message.type === 'recovered') {
    if (message.error) notify(message.error);
    if (message.id !== acceptAfterRecovery) return;
    acceptAfterRecovery = undefined;
    if (message.error) return;
    conflictDraft = undefined; $('conflict').hidden = true; updateDocument(confirmed);
    view.setProps({ editable });
    saveState({ base: undefined, draft: undefined, pending: false, version }); idleStatus();
  } else if (message.type === 'annotations') {
    annotations = message; showAnnotations();
  } else if (message.type === 'linkTargets' || message.type === 'rename') {
    questions.get(message.id)?.(message); questions.delete(message.id);
  } else if (message.type === 'images') {
    images.receive(message.urls);
  } else if (message.type === 'image') {
    if (local && message.path && conflictDraft === undefined) closeSource();
    const pos = pendingImages.get(message.id); pendingImages.delete(message.id);
    if (message.error) { notify(message.error); if (!inFlight && conflictDraft === undefined) idleStatus(); }
    else if (message.path) {
      if (pos === undefined || conflictDraft !== undefined) {
        notify(english() ? `Image saved. Insert ${message.path} after reconciling edits.` : `图片已保存，请在处理文档修改后插入 ${message.path}`);
        if (!inFlight && conflictDraft === undefined) idleStatus();
      }
      else { view.dispatch(view.state.tr.insert(Math.min(pos, view.state.doc.content.size), schema.nodes.image.create({ src: message.path, alt: t('图片') }))); notify('图片已保存，并插入相对路径。'); }
    }
    finishImage(message.id, !!message.error || pos === undefined || !message.path);
  } else if (message.type === 'saved') {
    fileDirty = message.dirty;
    if (!inFlight && conflictDraft === undefined) idleStatus();
    if (!message.success) notify('文档尚未保存，请检查文件权限或重试。');
  } else if (message.type === 'notice') { notify(message.message); }
  else if (message.type === 'error') { notify(message.message); }
}
function applyPendingRemote() {
  const pending = pendingRemote; pendingRemote = undefined;
  if (pending && pending.version >= version && (pending.version > version || pending.text === confirmed)) receive(pending);
}

function topLevel(pos = view.state.selection.from) {
  const $pos = view.state.doc.resolve(Math.min(pos, view.state.doc.content.size));
  const index = Math.min($pos.index(0), view.state.doc.childCount - 1);
  return { index, pos: $pos.posAtIndex(index, 0), node: view.state.doc.child(index) };
}
function openSource(pos?: number) {
  if (local) { local.cm.focus(); return; }
  if (conflictDraft !== undefined) return;
  if (locked()) { notify(settings.readOnly ? '此文件只读，无法编辑。' : '当前为只读模式，点击底部“只读”恢复编辑。'); return; }
  const block = topLevel(pos), saved = snapshot(), {text} = saved;
  const { from, to } = saved.range(block.index);
  const asLocal = (point: number) => text.slice(from, Math.max(from, Math.min(to, pmToSource(saved, point)))).replace(/\r\n/g,'\n').length;
  const anchor = asLocal(pos ?? view.state.selection.anchor), head = asLocal(pos ?? view.state.selection.head);
  const panel = document.createElement('div'); panel.className = 'source-panel'; panel.contentEditable = 'false';
  const header = document.createElement('div'); header.className = 'source-heading'; header.textContent = t('段落源码');
  const hint = document.createElement('span'); hint.textContent = t('Esc / Ctrl+Enter 返回排版'); const done = document.createElement('button'); done.textContent = t('完成'); done.onclick = () => closeSource(); header.append(hint, done); panel.append(header);
  const cm = sourceEditor(panel, text.slice(from, to), value => { if (local) { local.text = value.replace(/\n/g, source.eol); flush(); scheduleUI(); } }, () => closeSource(), history);
  local = { panel, cm, pos: block.pos, size: block.node.nodeSize, prefix: text.slice(0, from), suffix: text.slice(to), text: text.slice(from, to), selection: view.state.selection.from };
  view.setProps({ editable }); view.updateState(view.state.apply(view.state.tr));
  $('source-handle').hidden = true; $('bubble').hidden = true; updateMode();
  cm.dispatch({selection:{anchor, head},scrollIntoView:true});
  cm.focus(); scheduleUI();
}
function closeSource(commit = true) {
  if (!local) return;
  const text = currentText(), selection = sourceOffset(), cm = local.cm; local = undefined;
  const anchor = selection + cm.state.doc.sliceString(0,cm.state.selection.main.anchor,source.eol).length - cm.state.doc.sliceString(0,cm.state.selection.main.head,source.eol).length;
  cm.destroy(); view.updateState(view.state.apply(view.state.tr));
  if (commit) {
    if (text !== snapshot().text) updateDocument(text, selection);
    const at = (offset: number) => view.state.doc.resolve(sourceToPm(snapshot(),offset));
    view.dispatch(view.state.tr.setSelection(TextSelection.between(at(anchor), at(selection))));
    flush();
  }
  updateMode(); view.focus(); scheduleUI();
}
function sourceOffset(pos = view.state.selection.head) {
  return local ? local.prefix.length + local.cm.state.doc.sliceString(0,local.cm.state.selection.main.head,source.eol).length : pmToSource(snapshot(),pos);
}
/** Floating controls stay inside the page, whatever is above it. */
function pageTop() { return $('canvas').getBoundingClientRect().top; }
function scheduleUI() { cancelAnimationFrame(raf); raf = requestAnimationFrame(updateUI); }
function updateUI() {
  if (!view) return;
  const state = view.state, selection = state.selection;
  const info = documentInfo(state.doc);
  const filter = $<HTMLInputElement>('outline-filter').value.toLocaleLowerCase();
  if (!$('outline').hidden && (outlineDoc !== state.doc || lastOutlineFilter !== filter)) {
    outlineDoc = state.doc; lastOutlineFilter = filter;
    updateOutline(filter);
  }
  $('heading-count').textContent = english() ? `${info.headings.length} sections` : `${info.headings.length} 节`;
  updateActiveHeading();
  $('document-stats').textContent = english()
    ? `${info.words.toLocaleString()} words · ${info.characters.toLocaleString()} chars · ~${info.minutes} min${info.tasks ? ` · ${info.completed}/${info.tasks} tasks` : ''}`
    : `${info.words.toLocaleString()} 字/词 · ${info.characters.toLocaleString()} 字符 · 约 ${info.minutes} 分钟${info.tasks ? ` · ${info.completed}/${info.tasks} 任务` : ''}`;
  const selected = selection.empty || local ? 0 : textMetrics(state.doc.textBetween(selection.from, selection.to, '\n')).characters;
  $('selection-stats').textContent = selection.empty || local ? '' : english() ? `${selected} characters selected` : `已选 ${selected} 字符`;
  $('empty-hint').hidden = !!local || !(state.doc.childCount === 1 && state.doc.firstChild?.type === schema.nodes.paragraph && !state.doc.firstChild.content.size);
  const selectedBlock = selection.$from.parent;
  $<HTMLSelectElement>('block-type').value = selectedBlock.type === schema.nodes.heading ? `h${selectedBlock.attrs.level}` : selectedBlock.type.name === 'code_block' ? 'code_block' : 'paragraph';
  $<HTMLSelectElement>('block-type').disabled = !!local || conflictDraft !== undefined;
  for (const level of [1, 2, 3]) document.querySelector(`[data-action="h${level}"]`)!.setAttribute('aria-pressed', String(selectedBlock.type === schema.nodes.heading && selectedBlock.attrs.level === level));
  for (const [action, name] of [['bold', 'strong'], ['italic', 'em'], ['strike', 'strike'], ['code', 'code']]) {
    const mark = schema.marks[name];
    const pressed = selection.empty ? !!mark.isInSet(state.storedMarks ?? selection.$from.marks()) : state.doc.rangeHasMark(selection.from, selection.to, mark);
    document.querySelectorAll(`[data-action="${action}"]`).forEach(button => button.setAttribute('aria-pressed', String(pressed)));
  }
  if (!$('find-bar').hidden) updateFindUI();
  $('table-tools').hidden = !isInTable(state) || !!local;
  const bubble = $('bubble'); bubble.hidden = selection.empty || !!local || !view.hasFocus() || selection instanceof NodeSelection || selection instanceof CellSelection || suppressBubble;
  if (!bubble.hidden) {
    const coords = view.coordsAtPos(selection.from); const above = coords.top - bubble.offsetHeight - 6;
    // Near the top of a page without a toolbar there is only room below.
    bubble.style.top = `${above >= pageTop() + 2 ? above : Math.min(window.innerHeight - bubble.offsetHeight - 34, view.coordsAtPos(selection.to).bottom + 6)}px`;
    bubble.style.left = `${Math.max(8, Math.min(window.innerWidth - bubble.offsetWidth - 8, coords.left))}px`;
  }
  const handle = $('source-handle'); handle.hidden = !!local || locked() || !view.hasFocus();
  if (!handle.hidden) { const block = topLevel(); const dom = view.nodeDOM(block.pos) as HTMLElement; if (dom?.getBoundingClientRect) { const rect = dom.getBoundingClientRect(); handle.style.top = `${Math.max(pageTop() + 4, rect.top)}px`; handle.style.left = `${Math.max(0, rect.left - 32)}px`; } }
  updateProblems();
  if (gutterStale) { gutterStale = false; paintChanges(view, $('change-gutter')); }
}
function updateProblems() {
  const problems = problemsIn(view.state), button = $('problems');
  button.hidden = !problems.length;
  if (!problems.length) return;
  button.textContent = `⚠ ${problems.length}`;
  button.dataset.severity = String(Math.min(...problems.map(p => p.severity)));
  button.setAttribute('aria-label', english() ? `${problems.length} problems, go to the next one` : `${problems.length} 个问题，跳到下一个`);
}
function goToProblem(direction = 1) {
  const problems = problemsIn(view.state), { from } = view.state.selection;
  const next = direction > 0 ? problems.find(p => p.from > from) ?? problems[0] : problems.filter(p => p.from < from).at(-1) ?? problems.at(-1);
  if (!next) { notify('没有发现问题。'); return; }
  if (local) closeSource();
  showPosition(next.from); notify(next.message);
}
function showPosition(pos: number) {
  const unfold = unfoldAt(view.state, pos); if (unfold) view.dispatch(unfold);
  // ProseMirror only scrolls to a selection that already has DOM focus.
  view.focus(); view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))).scrollIntoView());
}
function updateOutline(filter: string) {
  const headings = $('headings');
  const visible = documentInfo(view.state.doc).headings
    .map(({ text, level }, index) => ({ text, level, index }))
    .filter(heading => heading.text.toLocaleLowerCase().includes(filter));
  // Body edits can move every heading while leaving every outline label intact.
  const signature = JSON.stringify([visible, filter]);
  if (signature === headingSignature) return;
  headingSignature = signature; headings.replaceChildren(); activeHeading = undefined;
  for (const { text, level, index } of visible) {
    const button = document.createElement('button');
    button.style.paddingLeft = `${10 + (level - 1) * 12}px`;
    button.dataset.headingIndex = String(index); button.title = text || t('未命名章节');
    const levelTag = document.createElement('span'); levelTag.className = 'heading-level';
    levelTag.textContent = `H${level}`; levelTag.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span'); label.textContent = button.title;
    button.append(levelTag, label);
    button.onclick = () => {
      if (local) closeSource();
      const current = documentInfo(view.state.doc).headings[index];
      if (!current) return;
      showPosition(current.pos + 1);
      if (window.innerWidth <= 760) action('outline');
    };
    headings.append(button);
  }
  if (!visible.length) {
    const hint = document.createElement('p'); hint.className = 'empty-hint';
    hint.textContent = t(filter ? '没有匹配的章节' : '使用标题组织文档'); headings.append(hint);
  }
}
function updateActiveHeading() {
  const canvas = $('canvas'), total = canvas.scrollHeight - canvas.clientHeight;
  $('reading-progress').textContent = `${total <= 0 ? 100 : Math.min(100, Math.round(canvas.scrollTop / total * 100))}%`;
  const headings = documentInfo(view.state.doc).headings;
  let low = 0, high = headings.length - 1, index = 0;
  const threshold = canvas.getBoundingClientRect().top + 70;
  while (low <= high) {
    const mid = (low + high) >> 1, dom = view.nodeDOM(headings[mid].pos) as HTMLElement | null;
    if (dom && dom.getBoundingClientRect().top <= threshold) { index = mid; low = mid + 1; } else high = mid - 1;
  }
  const heading = headings[index];
  $('section-label').textContent = heading?.text || 'Markdown';
  const next = heading && !$('outline').hidden ? $('headings').querySelector<HTMLElement>(`button[data-heading-index="${index}"]`) ?? undefined : undefined;
  if (next !== activeHeading) {
    activeHeading?.classList.remove('active'); activeHeading?.removeAttribute('aria-current');
    next?.classList.add('active'); next?.setAttribute('aria-current', 'location'); activeHeading = next;
  }
}
function navigateHeading(slug: string) {
  let decoded: string; try { decoded = decodeURIComponent(slug); } catch { notify('此章节链接的编码无效。'); return; }
  const heading = documentInfo(view.state.doc).headings.find(h => h.slug === decoded);
  if (heading) showPosition(heading.pos + 1);
  else notify('文档中没有找到这个章节。');
}
async function form(title: string, fields: { name: string; label: string; value?: string; required?: boolean; suggest?: boolean }[]): Promise<Record<string,string> | undefined> {
  const dialog = $<HTMLDialogElement>('form-dialog'); $('form-title').textContent = t(title); $('form-fields').replaceChildren();
  for (const field of fields) { const label = document.createElement('label'); label.textContent = t(field.label); const input = document.createElement('input'); input.name = field.name; input.value = field.value ?? ''; input.required = !!field.required; label.append(input); if (field.suggest) suggestTargets(input, label); $('form-fields').append(label); }
  dialog.returnValue = ''; dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close', () => { const result = dialog.returnValue === 'ok' ? Object.fromEntries(new FormData(dialog.querySelector('form')!).entries()) as Record<string,string> : undefined; resolve(result); }, { once: true }));
}
/** Complete workspace files, and headings behind `#`. */
function suggestTargets(input: HTMLInputElement, parent: HTMLElement) {
  const list = document.createElement('datalist'); list.id = 'link-targets';
  input.setAttribute('list', list.id); input.autocomplete = 'off'; parent.append(list);
  let timer: ReturnType<typeof setTimeout>, latest = 0;
  const show = (items: { path: string; label: string }[]) => list.replaceChildren(...items.map(({ path, label }) => new Option(label === path ? '' : label, path)));
  const update = async () => {
    const query = input.value, turn = ++latest;
    if (/^[a-z][\w+.-]*:/i.test(query)) return show([]);
    if (query.startsWith('#')) {
      const wanted = query.slice(1).toLowerCase();
      return show(documentInfo(view.state.doc).headings.filter(h => h.slug.includes(wanted) || h.text.toLowerCase().includes(wanted)).slice(0, 40).map(h => ({ path: '#' + h.slug, label: h.text })));
    }
    const { items } = await ask<'linkTargets'>({ type: 'linkTargets', query });
    if (turn === latest && input.isConnected) show(items);
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => void update(), 120); });
  void update();
}
async function rename() {
  if (local || conflictDraft !== undefined) return;
  if (locked()) { notify('当前为只读模式，点击底部“只读”恢复编辑。'); return; }
  readDOMSelection();
  if (inFlight || composing || operations.history || currentText() !== confirmed) { notify('正在同步，请稍后重试。'); return; }
  const { $head } = view.state.selection, saved = snapshot(), at = version;
  let offset = pmToSource(saved, $head.pos);
  // A link is renamed at its target, which only exists in the source.
  if ([$head.nodeBefore, $head.nodeAfter].some(node => node && schema.marks.link.isInSet(node.marks))) {
    const block = saved.range($head.index(0)), target = saved.text.indexOf('](', offset);
    if (target >= 0 && target < block.to) offset = target + 2;
  }
  const found = await ask<'rename'>({ type: 'rename', version: at, offset });
  if (found.name === undefined) { notify(found.error ?? ''); return; }
  const values = await form('重命名', [{ name: 'name', label: '新名称（指向它的链接会一起更新）', value: found.name, required: true }]);
  if (!values || values.name === found.name) return;
  const done = await ask<'rename'>({ type: 'rename', version: at, offset, name: values.name });
  if (done.error) notify(done.error); else notify('已重命名，相关链接已更新。');
  view.focus();
}
async function editLink() {
  if (local) closeSource();
  const doc = view.state.doc, { $from } = view.state.selection;
  let { from, to } = view.state.selection;
  const mark = $from.marks().find(m => m.type === schema.marks.link) ?? $from.nodeAfter?.marks.find(m => m.type === schema.marks.link);
  if (from === to && mark) {
    const linked = (index: number) => !!mark.isInSet($from.parent.maybeChild(index)?.marks ?? []);
    let first = $from.index();
    if (!linked(first)) first--;
    let end = first + 1;
    while (first > 0 && linked(first - 1)) first--;
    while (end < $from.parent.childCount && linked(end)) end++;
    from = $from.posAtIndex(first); to = $from.posAtIndex(end);
  }
  const label = doc.textBetween(from, to, '\n');
  const values = await form('编辑链接', [{ name:'text', label:'显示文字', value: label }, { name:'url', label:'链接地址（留空移除链接）', value: mark?.attrs.href, suggest: true }, { name:'title', label:'标题', value: mark?.attrs.title }]);
  if (!values) return;
  if (doc !== view.state.doc || conflictDraft !== undefined) { notify('文档已变化，请重新选择链接。'); return; }
  const tr = view.state.tr;
  const newLabel = values.text || (from === to ? values.url : label);
  if (newLabel !== label) { tr.insertText(newLabel, from, to); to = from + newLabel.length; }
  tr.removeMark(from, to, schema.marks.link);
  if (values.url) {
    const title = values.title || null;
    const link = mark?.attrs.href === values.url && mark.attrs.title === title ? mark : schema.marks.link.create({ href: values.url, title });
    tr.addMark(from, to, link);
  }
  view.dispatch(tr); view.focus();
}
async function editImage(pos?: number) {
  const doc = view.state.doc, node = pos === undefined ? undefined : doc.nodeAt(pos);
  const values = await form(node ? '编辑图片' : '插入图片', [{ name:'src', label:'路径或 URL', value: node?.attrs.src, required:true, suggest: true }, { name:'alt', label:'替代文字', value: node?.attrs.alt }, { name:'title', label:'标题', value: node?.attrs.title }]);
  if (!values) return;
  if (doc !== view.state.doc || conflictDraft !== undefined) { notify('文档已变化，请重新选择图片位置。'); return; }
  const title = values.title || null;
  const reference = node && values.src === node.attrs.src && title === node.attrs.title ? node.attrs.reference : null;
  const attrs = { ...node?.attrs, src: values.src, alt: values.alt, title, reference };
  view.dispatch(pos === undefined ? view.state.tr.replaceSelectionWith(schema.nodes.image.create(attrs)) : view.state.tr.setNodeMarkup(pos, undefined, attrs)); view.focus();
}
function finishImage(id: string, failed: boolean) {
  if (operations.imageFinished(id, failed, currentText())) notify('图片导入未完成，请检查内容后重新保存。');
  flush();
}
async function importImages(files: File[]) {
  if (conflictDraft !== undefined) return;
  const jobs = files.map(file => {
    const id = 'image-' + (++serial);
    pendingImages.set(id, view.state.selection.from); operations.imageStarted(id);
    return { file, id };
  });
  status('保存图片中');
  for (const {file,id} of jobs) {
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('图片不能大于 25 MB。');
      send({ type:'image', id, name:file.name || 'image.png', bytes:await file.arrayBuffer() });
    } catch (error) {
      pendingImages.delete(id); notify(error instanceof Error ? error.message : String(error)); finishImage(id, true);
    }
  }
}
const insertions = [
  ['heading','标题','Ctrl+Alt+1'], ['paragraph','正文',''], ['bullet','无序列表','- 空格'], ['ordered','有序列表','1. 空格'], ['task','任务清单',''], ['quote','引用','> 空格'], ['codeblock','代码块','```'], ['table','表格',''], ['image','图片','粘贴 / 拖入'], ['math','块级公式','$$'], ['inline-math','行内公式','$'], ['mermaid','Mermaid 图表',''], ['footnote','脚注',''], ['rule','分隔线',''],
];
let slashInsert = false;
function showInsert(slash = false) {
  const menu = $('insert-menu'); slashInsert = slash; menu.replaceChildren();
  for (const [id, label, key] of insertions) { const button = document.createElement('button'); button.setAttribute('role','menuitem'); const text = document.createElement('span'); text.textContent = english() && id === 'heading' ? 'Heading' : t(label); const hint = document.createElement('kbd'); hint.textContent = t(key); button.append(text,hint); button.onclick = () => { menu.hidden = true; if (slashInsert && view.state.selection.$from.parent.textContent === '/') view.dispatch(view.state.tr.delete(view.state.selection.from - 1, view.state.selection.from)); void insert(id); }; menu.append(button); }
  menu.hidden = false;
  // Without the toolbar the menu belongs to the caret, like after typing `/`.
  const button = document.querySelector('.toolbar [data-action="insert"]')!.getBoundingClientRect();
  let left = button.left, top = button.bottom + 4;
  if (slash || !button.width) { const c = view.coordsAtPos(view.state.selection.from); left = c.left; top = c.bottom + 6; }
  menu.style.left = `${Math.min(window.innerWidth - 240, Math.max(8, left))}px`; menu.style.top = `${Math.min(window.innerHeight - 350, Math.max(pageTop() + 4, top))}px`;
  if (!slash) menu.querySelector('button')?.focus();
}
function run(command: import('@milkdown/kit/prose/state').Command) { const ok = command(view.state, view.dispatch, view); view.focus(); return ok; }
function insertBlock(node: import('@milkdown/kit/prose/model').Node) { view.dispatch(view.state.tr.replaceSelectionWith(node).scrollIntoView()); view.focus(); }
async function insert(id: string) {
  if (local) closeSource();
  switch (id) {
    case 'heading': run(setBlockType(schema.nodes.heading, { level: 1 })); break;
    case 'paragraph': run(setBlockType(schema.nodes.paragraph)); break;
    case 'bullet': run(wrapInList(schema.nodes.bullet_list)); break;
    case 'ordered': run(wrapInList(schema.nodes.ordered_list)); break;
    case 'task': insertBlock(schema.nodes.bullet_list.create(null, schema.nodes.list_item.create({ checked:false }, schema.nodes.paragraph.create()))); break;
    case 'quote': run(wrapIn(schema.nodes.blockquote)); break;
    case 'codeblock': run(setBlockType(schema.nodes.code_block, { language:'text' })); break;
    case 'table': { const row = (header: boolean) => schema.nodes.table_row.create(null, [0,1,2].map(() => schema.nodes[header ? 'table_header' : 'table_cell'].create(null, schema.nodes.paragraph.create()))); insertBlock(schema.nodes.table.create(null, [row(true),row(false)])); break; }
    case 'image': await editImage(); break;
    case 'math': insertBlock(schema.nodes.math_block.create({ value:'E = mc^2' })); break;
    case 'inline-math': insertBlock(schema.nodes.inline_math.create({ value:'x^2' })); break;
    case 'mermaid': insertBlock(schema.nodes.code_block.create({ language:'mermaid' }, schema.text(english() ? 'flowchart LR\n  A[Start] --> B[End]' : 'flowchart LR\n  A[开始] --> B[结束]'))); break;
    case 'rule': insertBlock(schema.nodes.horizontal_rule.create()); break;
    case 'footnote': {
      const existing = new Set<string>(); view.state.doc.descendants(n => { if (n.attrs.identifier) existing.add(n.attrs.identifier); });
      let i = 1; while (existing.has(`${i}`)) i++;
      let tr = view.state.tr.replaceSelectionWith(schema.nodes.footnote_ref.create({ identifier:`${i}`, label:`${i}` }));
      tr = tr.insert(tr.doc.content.size, schema.nodes.footnote_definition.create({ identifier:`${i}`, label:`${i}` }, schema.nodes.paragraph.create(null, schema.text(t('脚注内容'))))); view.dispatch(tr); view.focus(); break;
    }
  }
}
function setReplaceOpen(open: boolean) {
  $('replace-row').hidden = !open;
  document.querySelector('[data-action="toggle-replace"]')!.setAttribute('aria-expanded', String(open));
}
function selectedQuery(): string | undefined {
  if (!view || local || conflictDraft !== undefined) return undefined;
  const sel = view.state.selection;
  if (sel.empty || !(sel instanceof TextSelection) || !sel.$from.sameParent(sel.$to)) return undefined;
  const parent = sel.$from.parent;
  if (!parent.isTextblock || (parent.type === schema.nodes.code_block && parent.attrs.language === 'mermaid')) return undefined;
  const text = view.state.doc.textBetween(sel.from, sel.to, '\n', '\uFFFC');
  if (!text || text.length > 200 || text.includes('\n') || text.includes('\uFFFC')) return undefined;
  return text;
}
function viewportAnchor(): number {
  const canvas = $('canvas'), canvasRect = canvas.getBoundingClientRect();
  try {
    const selCoords = view.coordsAtPos(view.state.selection.from);
    if (selCoords.bottom >= canvasRect.top && selCoords.top <= canvasRect.bottom) return view.state.selection.from;
  } catch { /* Fall back to probing the visible viewport. */ }
  const editorRect = $('editor').getBoundingClientRect();
  const x = Math.max(canvasRect.left + 8, Math.min(canvasRect.right - 8, editorRect.left + Math.min(80, editorRect.width / 2)));
  for (const offset of [72, 140, 220]) {
    const hit = view.posAtCoords({ left: x, top: Math.min(canvasRect.bottom - 8, canvasRect.top + offset) });
    if (hit) return hit.pos;
  }
  return view.state.selection.from;
}
function updateFindUI(all = docMatches()): SearchMatch[] {
  const query = $<HTMLInputElement>('search').value;
  if (!all.length) currentMatch = -1;
  else if (currentMatch >= all.length) currentMatch = all.length - 1;
  const emptyResult = !!query && !all.length;
  const count = $('match-count');
  count.textContent = !query ? '' : !all.length ? t('无结果') : currentMatch < 0 ? (english() ? `${all.length} matches` : `${all.length} 处`) : `${currentMatch + 1} / ${all.length}`;
  count.dataset.empty = String(emptyResult);
  $('search-box').dataset.empty = String(emptyResult);
  const disabled = !all.length;
  document.querySelectorAll<HTMLButtonElement>('#find-bar [data-action="replace"], #find-bar [data-action="replace-all"], #find-bar [data-action="find-prev"], #find-bar [data-action="find-next"]').forEach(b => b.disabled = disabled);
  return all;
}
function matchBoundingRect(match: SearchMatch): { top: number; bottom: number; left: number; right: number } | undefined {
  const spans = [...view.dom.querySelectorAll<HTMLElement>('.search-match-current')];
  if (spans.length) {
    let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
    for (const span of spans) {
      for (const rect of span.getClientRects()) {
        if (!rect.width && !rect.height) continue;
        top = Math.min(top, rect.top); bottom = Math.max(bottom, rect.bottom);
        left = Math.min(left, rect.left); right = Math.max(right, rect.right);
      }
    }
    if (top < bottom) return { top, bottom, left, right };
  }
  try {
    const start = view.coordsAtPos(match.from), end = view.coordsAtPos(match.to);
    return { top: Math.min(start.top, end.top), bottom: Math.max(start.bottom, end.bottom), left: Math.min(start.left, end.left), right: Math.max(start.right, end.right) };
  } catch { return undefined; }
}
function scrollToMatch(match: SearchMatch) {
  const rect = matchBoundingRect(match);
  if (!rect) return;
  const canvas = $('canvas'), canvasRect = canvas.getBoundingClientRect();
  const findBar = $('find-bar');
  const findRect = !findBar.hidden ? findBar.getBoundingClientRect() : null;
  const topObstruction = findRect && findRect.bottom > canvasRect.top ? findRect.bottom - canvasRect.top : 0;
  const tableTools = $('table-tools');
  const bottomObstruction = !tableTools.hidden ? Math.max(0, canvasRect.bottom - tableTools.getBoundingClientRect().top) : 0;
  const safeTop = canvasRect.top + Math.max(36, topObstruction + 20);
  const safeBottom = canvasRect.bottom - Math.max(36, bottomObstruction + 20);
  const matchHeight = rect.bottom - rect.top;
  const visibleHeight = Math.max(40, (canvasRect.bottom - bottomObstruction) - (canvasRect.top + topObstruction));
  if (rect.top < safeTop || rect.bottom > safeBottom) {
    const desiredTop = matchHeight >= visibleHeight
      ? canvasRect.top + topObstruction + 20
      : canvasRect.top + topObstruction + (visibleHeight - matchHeight) / 2;
    const maxScroll = Math.max(0, canvas.scrollHeight - canvas.clientHeight);
    canvas.scrollTop = Math.max(0, Math.min(maxScroll, canvas.scrollTop + (rect.top - desiredTop)));
  }
  if (canvas.scrollWidth > canvas.clientWidth) {
    const safeLeft = canvasRect.left + 24, safeRight = canvasRect.right - 24;
    if (rect.left < safeLeft || rect.right > safeRight) {
      const desiredLeft = canvasRect.left + Math.max(24, (canvasRect.width - (rect.right - rect.left)) / 2);
      const maxLeft = Math.max(0, canvas.scrollWidth - canvas.clientWidth);
      canvas.scrollLeft = Math.max(0, Math.min(maxLeft, canvas.scrollLeft + (rect.left - desiredLeft)));
    }
  }
  updateActiveHeading();
}
function focusMatch(index: number, scroll = true) {
  const all = docMatches();
  if (!all.length) {
    currentMatch = -1;
    updateFindUI(all);
    view.dispatch(view.state.tr.setMeta(findKey, true));
    return;
  }
  currentMatch = ((index % all.length) + all.length) % all.length;
  const match = all[currentMatch];
  suppressBubble = true;
  const savedScroll = $('canvas').scrollTop;
  const unfold = unfoldAt(view.state, match.from); if (unfold) view.dispatch(unfold.setMeta(findKey, true));
  const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, match.from, match.to)).setMeta(findKey, true);
  view.dispatch(tr);
  $('canvas').scrollTop = savedScroll;
  updateFindUI(all);
  if (scroll) scrollToMatch(match);
}
function applySearchInput() {
  const all = docMatches();
  if (all.length) focusMatch(pickMatchIndex(all, findStartPos, true), true);
  else {
    currentMatch = -1;
    updateFindUI(all);
    view.dispatch(view.state.tr.setMeta(findKey, true));
  }
}
function openFind(withReplace: boolean) {
  if (local) closeSource();
  const wasHidden = $('find-bar').hidden;
  const searchInput = $<HTMLInputElement>('search');
  const replaceInput = $<HTMLInputElement>('replacement');
  const fromSelection = (wasHidden || view.hasFocus()) ? selectedQuery() : undefined;
  if (wasHidden) setReplaceOpen(withReplace);
  else if (withReplace) setReplaceOpen(true);
  $('find-bar').hidden = false;
  findStartPos = fromSelection !== undefined ? view.state.selection.from : viewportAnchor();
  if (fromSelection !== undefined) searchInput.value = fromSelection;
  const all = docMatches();
  if (all.length) focusMatch(pickMatchIndex(all, findStartPos, true), fromSelection === undefined);
  else {
    currentMatch = -1;
    updateFindUI(all);
    view.dispatch(view.state.tr.setMeta(findKey, true));
  }
  const target = withReplace && searchInput.value ? replaceInput : searchInput;
  target.focus();
  target.select();
}
function findNext(direction: number) {
  if (local) closeSource();
  const all = docMatches();
  if (!all.length) { updateFindUI(all); return; }
  const next = currentMatch < 0 ? (direction < 0 ? all.length - 1 : 0) : (currentMatch + direction + all.length) % all.length;
  findStartPos = all[next].from;
  focusMatch(next, true);
}

function replace(all: boolean) {
  if (local) closeSource();
  const points = docMatches(), replacement = $<HTMLInputElement>('replacement').value;
  if (!points.length) { updateFindUI(points); return; }
  const tr = view.state.tr.setMeta(findKey, true);
  if (all) {
    const { changed, unsafe } = replaceRanges(tr, points, replacement);
    currentMatch = -1;
    view.dispatch(tr);
    notify(english() ? `Replaced ${changed}.${unsafe ? ` Skipped ${unsafe} matches across styles.` : ''}` : unsafe ? `已替换 ${changed} 处，跳过 ${unsafe} 处跨格式匹配。` : `已替换 ${changed} 处。`);
    const remaining = docMatches();
    if (remaining.length) focusMatch(0, true);
    else updateFindUI(remaining);
  } else {
    const idx = currentMatch >= 0 && currentMatch < points.length ? currentMatch : 0;
    const target = points[idx];
    const result = replaceRange(tr, target.from, target.to, replacement);
    if (result !== 'changed') {
      if (result === 'unsafe') notify('已跳过跨格式匹配，请分段修改以保留链接和样式。');
      findNext(1); return;
    }
    const afterPos = target.from + replacement.length;
    view.dispatch(tr);
    const remaining = docMatches();
    if (remaining.length) {
      const next = pickMatchIndex(remaining, afterPos, false);
      findStartPos = remaining[next].from;
      focusMatch(next, true);
    } else {
      currentMatch = -1;
      updateFindUI(remaining);
      view.dispatch(view.state.tr.setMeta(findKey, true));
    }
  }
}
const viewing = new Set(['outline','find','toggle-replace','close-find','find-prev','find-next','match-case','match-word','match-code','native','focus','help','copy-markdown','reset-zoom','readOnly','theme','toolbar','nextProblem','open-changes']);
/** A second click takes the text out of the list or quote again. */
function toggleWrapper(id: string) {
  const type = schema.nodes[{ bullet: 'bullet_list', ordered: 'ordered_list', quote: 'blockquote' }[id]!];
  const { $from } = view.state.selection;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === type) { run(id === 'quote' ? lift : liftListItem(schema.nodes.list_item)); return; }
  void insert(id);
}
function action(id: string) {
  if (conflictDraft !== undefined && !['outline','find','find-replace','toggle-replace','close-find','find-prev','find-next','match-case','match-word','match-code','native','focus','help','copy-markdown','theme','toolbar','open-changes'].includes(id)) { notify('请先比较并处理文档冲突。'); return; }
  if (locked() && !viewing.has(id)) { notify(settings.readOnly ? '此文件只读，无法编辑。' : '当前为只读模式，点击底部“只读”恢复编辑。'); return; }
  if (['bullet','ordered','quote'].includes(id)) { toggleWrapper(id); return; }
  if (/^h[1-6]$/.test(id)) { const level = +id[1], { parent } = view.state.selection.$from; run(parent.type === schema.nodes.heading && parent.attrs.level === level ? setBlockType(schema.nodes.paragraph) : setBlockType(schema.nodes.heading, { level })); return; }
  if (id.startsWith('align-')) { run(alignColumn(id.slice(6))); return; }
  const commands: Record<string, import('@milkdown/kit/prose/state').Command> = { bold:toggleInline('strong'), italic:toggleInline('em'), strike:toggleInline('strike'), code:toggleMark(schema.marks.code), 'row-add':addRowAfter, 'col-add':addColumnAfter, 'row-delete':deleteRow, 'col-delete':deleteColumn, 'table-delete':deleteTable };
  if (commands[id]) { if (local) closeSource(); run(commands[id]); return; }
  switch (id) {
    case 'outline': $('outline').hidden = !$('outline').hidden; document.querySelector('[data-action="outline"]')!.setAttribute('aria-expanded', String(!$('outline').hidden)); persistUI(); scheduleUI(); break;
    case 'focus': setFocusMode(!focusMode); view.focus(); break;
    case 'reset-zoom': wheelZoomDelta = 0; setContentZoom(100); break;
    case 'readOnly': setLocked(!userLocked); break;
    case 'theme': send({ type: 'setting', name: 'theme', value: nextTheme() }); break;
    case 'toolbar': send({ type: 'setting', name: 'toolbar', value: settings.toolbar === false }); break;
    case 'nextProblem': goToProblem(); break;
    case 'open-changes': send({ type: 'openChanges' }); break;
    case 'rename': void rename(); break;
    case 'help': $<HTMLDialogElement>('help-dialog').showModal(); break;
    case 'copy-markdown': send({ type: 'copy', text: conflictDraft ?? currentText() }); break;
    case 'undo': history(false); break;
    case 'redo': history(true); break;
    case 'insert': showInsert(); break;
    case 'source': openSource(); break;
    case 'native': if (isStandalone) { notify('在 VS Code 插件中可打开对应源码；此处为浏览器预览。'); } else send({ type:'source', offset:sourceOffset() }); break;
    case 'find': openFind(false); break;
    case 'find-replace': openFind(true); break;
    case 'toggle-replace': setReplaceOpen($('replace-row').hidden); break;
    case 'close-find': {
      const savedScroll = $('canvas').scrollTop;
      $('find-bar').hidden = true;
      suppressBubble = false;
      view.dispatch(view.state.tr.setMeta(findKey, true));
      view.focus();
      $('canvas').scrollTop = savedScroll;
      break;
    }
    case 'find-prev': findNext(-1); break;
    case 'find-next': findNext(1); break;
    case 'replace': replace(false); break;
    case 'replace-all': replace(true); break;
    case 'match-case': case 'match-word': case 'match-code': {
      const key = id === 'match-case' ? 'caseSensitive' : id === 'match-code' ? 'includeCode' : 'wholeWord'; searchOptions[key] = !searchOptions[key];
      document.querySelector(`[data-action="${id}"]`)!.setAttribute('aria-pressed', String(searchOptions[key]));
      applySearchInput(); break;
    }
    case 'link': void editLink(); break;
  }
}
function alignColumn(align: string): import('@milkdown/kit/prose/state').Command {
  return (state, dispatch) => {
    const $pos = state.selection.$from;
    let depth = $pos.depth; while (depth > 0 && $pos.node(depth).type !== schema.nodes.table_row) depth--;
    if (!depth) return false;
    const column = $pos.index(depth), tableDepth = depth - 1, table = $pos.node(tableDepth), start = $pos.start(tableDepth);
    const tr = state.tr;
    table.forEach((row, rowOffset) => { let cellOffset=0; for(let i=0;i<row.childCount;i++){const cell=row.child(i);if(i===column)tr.setNodeMarkup(start+rowOffset+1+cellOffset,undefined,{...cell.attrs,align});cellOffset+=cell.nodeSize;} });
    dispatch?.(tr); return true;
  };
}
document.addEventListener('mousedown', event => {
  const target = event.target as HTMLElement, button = target.closest('[data-action]');
  if ((button || target.closest('#block-type')) && view?.hasFocus()) readDOMSelection();
  if (button && button.getAttribute('data-action') !== 'find') event.preventDefault();
});
document.addEventListener('click', event => { const target = event.target as HTMLElement; const button = target.closest<HTMLElement>('[data-action]'); if (button && view) action(button.dataset.action!); if (!target.closest('#insert-menu') && !target.closest('[data-action="insert"]') && target !== view?.dom) $('insert-menu').hidden = true; });
$('source-handle').onmousedown = e => e.preventDefault(); $('source-handle').onclick = () => openSource();
$('canvas').addEventListener('wheel', event => {
  if (!view || !(event.ctrlKey || event.metaKey) || !Number.isFinite(event.deltaY) || event.deltaY === 0) return;
  event.preventDefault(); event.stopPropagation();
  // Accumulate small trackpad deltas; a mouse notch is normally 100 pixels or 3 lines.
  const delta = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 100 : 1);
  if (event.timeStamp - lastZoomWheel > 250 || Math.sign(delta) !== Math.sign(wheelZoomDelta)) wheelZoomDelta = 0;
  lastZoomWheel = event.timeStamp; wheelZoomDelta += delta;
  const steps = Math.trunc(wheelZoomDelta / 100);
  if (steps) { wheelZoomDelta -= steps * 100; setContentZoom(contentZoom - steps * 10, { x: event.clientX, y: event.clientY }); }
}, { passive: false, capture: true });
$('canvas').addEventListener('scroll', () => {
  $('bubble').hidden = true; $('source-handle').hidden = true;
  if (!scrollFrame) scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; if (view) updateActiveHeading(); });
  clearTimeout(scrollSaveTimer); scrollSaveTimer = setTimeout(persistUI, 300);
}, { passive: true });
window.addEventListener('resize', scheduleUI);
// Images, diagrams and folding move everything below them.
new ResizeObserver(() => { sizeZoomedContent(); gutterStale = true; scheduleUI(); }).observe($('editor'));
$('outline-filter').addEventListener('input', scheduleUI);
$('block-type').addEventListener('change', () => {
  const value = $<HTMLSelectElement>('block-type').value;
  if (conflictDraft !== undefined || local) return;
  run(value === 'paragraph' ? setBlockType(schema.nodes.paragraph) : setBlockType(schema.nodes.heading, { level: +value.slice(1) }));
});
$('search').addEventListener('compositionstart', () => { searchComposing = true; });
$('search').addEventListener('compositionend', () => { searchComposing = false; applySearchInput(); });
$('search').addEventListener('input', e => { if (searchComposing || (e as InputEvent).isComposing) return; applySearchInput(); });
$('search').addEventListener('keydown', e => {
  if (e.isComposing || searchComposing || e.keyCode === 229) return;
  if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); }
});
$('replacement').addEventListener('compositionstart', () => { searchComposing = true; });
$('replacement').addEventListener('compositionend', () => { searchComposing = false; });
$('replacement').addEventListener('keydown', e => {
  if (e.isComposing || searchComposing || e.keyCode === 229) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    if ((e.ctrlKey || e.metaKey) && e.altKey) replace(true);
    else if (!e.shiftKey) replace(false);
  }
});
function recover(accept: boolean) {
  if (conflictDraft === undefined || acceptAfterRecovery) return;
  const id = `recover-${++serial}`;
  if (accept) acceptAfterRecovery = id;
  send({ type: 'recover', id, text: conflictDraft });
}
$('recover').onclick = () => recover(false);
$('accept-remote').onclick = () => recover(true);
document.addEventListener('keydown', e => {
  if (!view || e.defaultPrevented || e.isComposing || composing || searchComposing || document.querySelector('dialog[open]')) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  const matchKey = (letter: string, code: string) => key === letter || ((e.key === 'Process' || e.altKey) && e.code === code);
  if (mod && e.shiftKey && ((settings.focusShortcut !== false && matchKey('f', 'KeyF')) || matchKey('o', 'KeyO'))) { e.preventDefault(); action(matchKey('f', 'KeyF') ? 'focus' : 'outline'); return; }
  if (mod && !e.shiftKey && !e.altKey && (matchKey('f', 'KeyF') || matchKey('h', 'KeyH'))) { e.preventDefault(); action(matchKey('h', 'KeyH') ? 'find-replace' : 'find'); return; }
  if (e.key === 'F8') { e.preventDefault(); goToProblem(e.shiftKey ? -1 : 1); return; }
  if (!$('find-bar').hidden) {
    if (e.key === 'F3') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); return; }
    if (e.altKey && !mod && matchKey('c', 'KeyC')) { e.preventDefault(); action('match-case'); return; }
    if (e.altKey && !mod && matchKey('w', 'KeyW')) { e.preventDefault(); action('match-word'); return; }
  }
  if (!$('insert-menu').hidden && (e.target as HTMLElement).closest('#insert-menu') && ['ArrowDown','ArrowUp'].includes(e.key)) {
    const buttons=[...$('insert-menu').querySelectorAll('button')], index=buttons.findIndex(b=>b===document.activeElement);
    buttons[(index+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();e.preventDefault();
  }
  if (e.key === 'Escape') {
    if (!$('insert-menu').hidden) { $('insert-menu').hidden = true; view.focus(); }
    else if (!$('find-bar').hidden) action('close-find');
    else if (focusMode) setFocusMode(false);
  }
  if (mod && matchKey('s', 'KeyS')) { e.preventDefault(); afterSync('save'); }
});
listen(receive); send({ type:'ready' });
