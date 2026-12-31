import type { Node as PMNode } from '@milkdown/kit/prose/model';
import type { EditorView as PMView, NodeView } from '@milkdown/kit/prose/view';
import { EditorView, keymap, lineNumbers, ViewPlugin } from '@codemirror/view';
import { Compartment, EditorState } from '@codemirror/state';
import { defaultKeymap, selectAll } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import katex from 'katex';
import { schema } from '../core/schema';
import { codeLanguages, loadCodeLanguage } from './code-highlight';
import { latexCompletion } from './latex-completion';
import { onLanguageChange, t } from './i18n';
import { appearance, onAppearanceChange } from './appearance';

export function sourceEditor(parent: HTMLElement, value: string, change: (text: string) => void, close: () => void, history: (redo: boolean) => void, mode: 'markdown' | 'latex' | 'mermaid' = 'markdown'): EditorView {
  const locale = new Compartment();
  const labels = () => [
    EditorView.contentAttributes.of({ 'aria-label': t('源码编辑区'), spellcheck: 'false' }),
    EditorState.phrases.of({ Completions: t('命令补全') }),
  ];
  return new EditorView({ parent, state: EditorState.create({ doc: value, extensions: [
    mode === 'markdown' ? markdown() : mode === 'latex' ? latexCompletion : [], EditorView.lineWrapping, lineNumbers(),
    locale.of(labels()),
    ViewPlugin.define(view => ({
      destroy: onLanguageChange(() => view.dispatch({ effects: locale.reconfigure(labels()) })),
    })),
    // Once a Ctrl+A reaches the window, VS Code selects the whole webview, so typing would replace the document.
    keymap.of([{ key: 'Mod-a', run: selectAll, stopPropagation: true }, { key: 'Escape', run: () => { close(); return true; } }, { key: 'Mod-Enter', run: () => { close(); return true; } }, { key: 'Mod-z', run: () => { history(false); return true; } }, { key: 'Mod-Shift-z', run: () => { history(true); return true; } }, ...defaultKeymap]),
    EditorView.updateListener.of(update => { if (update.docChanged) change(update.state.doc.toString()); }),
  ] }) });
}
let diagramSequence = 0;
let mermaidPromise: Promise<typeof import('mermaid').default> | undefined;
let diagramAppearance: string | undefined;
async function diagram(value: string) {
  mermaidPromise ??= import('mermaid').then(m => m.default);
  const mermaid = await mermaidPromise;
  // Mermaid writes its colors into the SVG, so each appearance needs its own.
  if (diagramAppearance !== appearance()) {
    diagramAppearance = appearance();
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: diagramAppearance === 'dark' ? 'dark' : 'neutral', suppressErrorRendering: true });
  }
  const { svg } = await mermaid.render(`diagram-${++diagramSequence}`, value);
  // Each SVG references its own element IDs, even when two diagrams have identical source.
  return svg;
}
export interface ViewActions { image(pos: number): void; history(redo: boolean): void; copy(text: string): void; resolve(path: string, element: HTMLImageElement): void }
// One observer serves the entire document. Keep the placeholder in the layout
// so offscreen source stays navigable before KaTeX or Mermaid is requested.
const pending = new WeakMap<Element, () => void>();
let viewport: IntersectionObserver | undefined;
function deferRender(element: HTMLElement, render: () => void) {
  if (typeof IntersectionObserver === 'undefined') { render(); return; }
  viewport ??= new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const work = pending.get(entry.target);
      cancelRender(entry.target);
      work?.();
    }
  }, { root: document.getElementById('canvas'), rootMargin: '850px 0px' });
  pending.set(element, render);
  viewport.observe(element);
}
function cancelRender(element: Element) {
  viewport?.unobserve(element);
  pending.delete(element);
}

export class FormulaView implements NodeView {
  dom: HTMLElement;
  private preview: HTMLElement;
  private editor?: EditorView;
  private editArea?: HTMLElement;
  private timer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private destroyed = false;
  private isDiagram: boolean;
  private lockObserver?: MutationObserver;
  private layoutObserver?: ResizeObserver;
  private pendingTemplate?: HTMLElement;
  private stopLanguage: () => void;
  private stopAppearance?: () => void;
  private errorDetail?: string;
  constructor(private node: PMNode, private view: PMView, private getPos: () => number | undefined, private actions: ViewActions) {
    this.isDiagram = node.type.name === 'code_block';
    this.dom = document.createElement(node.isInline ? 'span' : 'div');
    this.dom.className = `special-node ${node.isInline ? 'inline-math' : 'block-special'}`; this.dom.contentEditable = 'false';
    this.preview = document.createElement(node.isInline ? 'span' : 'div'); this.preview.className = 'formula-preview'; this.preview.tabIndex = 0;
    this.preview.setAttribute('role', 'button');
    this.updateLabels();
    this.stopLanguage = onLanguageChange(() => this.updateLabels());
    this.preview.addEventListener('click', () => this.open());
    this.preview.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.open(); }
    });
    this.preview.classList.add('render-pending');
    if (this.isDiagram) this.preview.classList.add('diagram');
    this.dom.append(this.preview);
    deferRender(this.preview, () => void this.render());
    if (this.isDiagram) this.stopAppearance = onAppearanceChange(() => { this.generation++; deferRender(this.preview, () => void this.render()); });
  }
  private updateLabels() {
    this.preview.setAttribute('aria-label', t(this.isDiagram ? '编辑 Mermaid 图表' : '编辑公式'));
    if (this.errorDetail !== undefined) {
      const message = t(this.isDiagram ? '图表暂时无法渲染 · 点击修改' : '公式暂时无法渲染 · 点击修改');
      this.preview.textContent = message + '\n' + this.errorDetail;
    }
    if (!this.editArea) return;
    const templates = this.editArea.querySelector('select')!;
    templates.setAttribute('aria-label', t('插入模板'));
    templates.replaceChildren();
    const options = this.isDiagram ? [
      ['', '插入模板'],
      [`flowchart LR\n  A[${t('开始')}] --> B[${t('结束')}]`, '流程图'],
      [`sequenceDiagram\n  Alice->>Bob: ${t('消息')}\n  Bob-->>Alice: ${t('回复')}`, '时序图'],
    ] : [['', '插入模板'], ['\\frac{a}{b}', '分式'], ['\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}', '矩阵'], ['\\sum_{i=1}^{n} x_i', '求和'], ['\\sqrt{x}', '根号'], ['\\int_a^b f(x)\\,dx', '积分'], ['\\lim_{x \\to 0}', '极限']];
    for (const [value, label] of options) templates.add(new Option(t(label), value));
    this.editArea.querySelector('.source-heading button')!.textContent = t('完成');
    if (this.pendingTemplate) {
      this.pendingTemplate.firstChild!.textContent = t('替换当前图表？');
      this.pendingTemplate.querySelector('button')!.textContent = t('取消');
      this.pendingTemplate.querySelector('.primary')!.textContent = t('替换整图');
    }
  }
  private value() { return this.isDiagram ? this.node.textContent : this.node.attrs.value; }
  private async render() {
    if (this.destroyed) return;
    const generation = ++this.generation;
    try {
      const html = this.isDiagram ? await diagram(this.value()) : katex.renderToString(this.value(), { displayMode: !this.node.isInline, throwOnError: true, trust: false, strict: 'warn' });
      if (generation !== this.generation || this.destroyed) return;
      this.errorDetail = undefined;
      this.preview.innerHTML = html; this.preview.classList.remove('render-error');
    } catch (error: any) {
      if (generation !== this.generation || this.destroyed) return;
      this.errorDetail = error.message?.split('\n')[0] ?? '';
      this.updateLabels();
      this.preview.classList.add('render-error');
    } finally {
      if (!this.destroyed && generation === this.generation) this.preview.classList.remove('render-pending');
    }
  }
  private insertTemplate(value: string) {
    this.pendingTemplate?.remove();
    const cm = this.editor;
    if (!cm || !this.view.editable) return;
    const current = cm.state.doc;
    const replace = (from: number, to: number) => {
      if (this.editor !== cm || !this.view.editable || cm.state.doc !== current) return;
      cm.dispatch({ changes: { from, to, insert: value }, selection: { anchor: from + value.length }, scrollIntoView: true });
      cm.focus();
    };
    if (!this.isDiagram || current.length === 0) {
      const { from, to } = cm.state.selection.main;
      replace(from, to);
      return;
    }
    const prompt = document.createElement('span');
    prompt.className = 'diagram-confirm';
    prompt.setAttribute('role', 'group');
    prompt.textContent = t('替换当前图表？');
    const cancel = document.createElement('button');
    cancel.textContent = t('取消');
    cancel.onclick = () => { prompt.remove(); cm.focus(); };
    const confirm = document.createElement('button');
    confirm.textContent = t('替换整图');
    confirm.className = 'primary';
    confirm.onclick = () => { prompt.remove(); replace(0, current.length); };
    prompt.onkeydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); cancel.click(); }
    };
    prompt.append(cancel, confirm);
    this.pendingTemplate = prompt;
    this.editArea!.insertBefore(prompt, cm.dom);
    cancel.focus();
  }
  private open() {
    if (!this.view.editable) return;
    if (pending.has(this.preview)) { cancelRender(this.preview); void this.render(); }
    if (this.editor) { this.editor.focus(); return; }
    this.editArea = document.createElement('span'); this.editArea.className = 'special-editor';
    const header = document.createElement('span'); header.className = 'source-heading';
    header.textContent = this.isDiagram ? 'Mermaid' : 'LaTeX';
    const templates = document.createElement('select');
    templates.onchange = () => { if (templates.value) this.insertTemplate(templates.value); templates.value = ''; };
    const done = document.createElement('button'); done.onclick = () => this.close(); header.append(templates, done);
    this.editArea.append(header); this.dom.append(this.editArea);
    this.updateLabels();
    this.editor = sourceEditor(this.editArea, this.value(), value => {
      if (!this.view.editable || this.value() === value) return;
      const pos = this.getPos(); if (pos === undefined) return;
      const tr = this.view.state.tr;
      if (this.isDiagram) tr.replaceWith(pos + 1, pos + this.node.nodeSize - 1, value ? schema.text(value) : []);
      else tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, value });
      this.view.dispatch(tr);
    }, () => this.close(), this.actions.history, this.isDiagram ? 'mermaid' : 'latex');
    // CodeMirror has its own contenteditable root. Remove it as soon as the
    // parent locks for a conflict or an open paragraph source editor.
    this.lockObserver = new MutationObserver(() => { if (!this.view.editable) this.close(false); });
    this.lockObserver.observe(this.view.dom, { attributes: true, attributeFilter: ['contenteditable'] });
    if (this.node.isInline) {
      const position = () => {
        const area = this.editArea;
        if (!area) return;
        const bounds = this.view.dom.getBoundingClientRect();
        const scale = bounds.width / this.view.dom.offsetWidth;
        if (!scale) return;
        area.style.width = Math.min(460, bounds.width / scale) + 'px';
        const offset = Math.min(0, (bounds.right - this.dom.getBoundingClientRect().left) / scale - area.offsetWidth);
        area.style.left = offset + 'px';
      };
      position();
      this.layoutObserver = new ResizeObserver(position);
      this.layoutObserver.observe(this.view.dom);
      this.layoutObserver.observe(this.dom);
    }
    this.editor.focus();
  }
  private close(focus = true) {
    this.lockObserver?.disconnect(); this.lockObserver = undefined;
    this.layoutObserver?.disconnect(); this.layoutObserver = undefined;
    this.pendingTemplate = undefined;
    this.editor?.destroy(); this.editor = undefined;
    this.editArea?.remove(); this.editArea = undefined;
    if (focus) this.view.focus();
  }
  update(node: PMNode) {
    if (node.type !== this.node.type || (this.isDiagram && node.attrs.language !== 'mermaid')) return false;
    const before = this.value(); this.node = node;
    if (before !== this.value()) {
      this.pendingTemplate?.remove(); this.pendingTemplate = undefined;
      this.generation++;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => deferRender(this.preview, () => void this.render()), 200);
      if (this.editor && this.editor.state.doc.toString() !== this.value()) this.editor.dispatch({ changes: { from: 0, to: this.editor.state.doc.length, insert: this.value() } });
    }
    return true;
  }
  stopEvent() { return true; }
  ignoreMutation() { return true; }
  destroy() {
    this.destroyed = true;
    this.stopLanguage(); this.stopAppearance?.();
    cancelRender(this.preview);
    clearTimeout(this.timer);
    this.close(false);
  }
}

/** A non-editable gutter keeps the line labels out of Markdown and the clipboard. */
export class CodeView implements NodeView {
  dom = document.createElement('div');
  contentDOM = document.createElement('code');
  private language = document.createElement('input');
  private fold = document.createElement('button');
  private pre = document.createElement('pre');
  private lines = document.createElement('span');
  private lineCount = 0;
  private stopLanguage: () => void;

  constructor(private node: PMNode, private view: PMView, getPos: () => number | undefined, actions: ViewActions) {
    this.dom.className = 'code-block';
    const bar = document.createElement('div'); bar.className = 'code-bar'; bar.contentEditable = 'false';
    this.fold.type = 'button';
    this.fold.className = 'code-fold';
    this.fold.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>';
    this.fold.onclick = () => this.setFolded(!this.pre.hidden);
    this.language.value = node.attrs.language;
    this.language.readOnly = !view.editable;
    if (!document.getElementById('code-languages')) {
      const list = document.createElement('datalist'); list.id = 'code-languages';
      for (const lang of codeLanguages) list.append(new Option(lang, lang));
      document.body.append(list);
    }
    this.language.setAttribute('list', 'code-languages');
    this.language.spellcheck = false;
    this.language.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') this.language.value = this.node.attrs.language;
      if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); this.language.blur(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') event.stopPropagation();
    };
    this.language.onchange = () => {
      const pos = getPos(), language = this.language.value.trim();
      if (!view.editable || pos === undefined || /[\s`]/.test(language) || language === this.node.attrs.language) {
        this.language.value = this.node.attrs.language;
        return;
      }
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...this.node.attrs, language }));
    };
    const copy = document.createElement('button'); copy.type = 'button'; copy.className = 'code-copy';
    copy.onclick = () => actions.copy(this.node.textContent);
    const numbers = document.createElement('button'); numbers.type = 'button'; numbers.className = 'code-numbers';
    numbers.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3l1-1v4M2 6h2M2 10c0-1.5 2.6-1.5 2 .4L2 13h2.5M7 4h7M7 11h7"/></svg>';
    const toggle = (show: boolean) => {
      this.lines.hidden = !show;
      numbers.title = t(show ? '隐藏行号' : '显示行号');
      numbers.setAttribute('aria-label', numbers.title);
      numbers.setAttribute('aria-pressed', String(show));
    };
    numbers.onclick = () => toggle(this.lines.hidden);
    const updateLabels = () => {
      this.language.placeholder = t('语言'); this.language.setAttribute('aria-label', t('代码语言'));
      copy.textContent = t('复制'); copy.setAttribute('aria-label', t('复制代码'));
      this.setFolded(this.pre.hidden);
      toggle(!this.lines.hidden);
    };
    updateLabels();
    this.stopLanguage = onLanguageChange(updateLabels);
    this.lines.className = 'code-lines';
    this.lines.setAttribute('aria-hidden', 'true'); this.lines.contentEditable = 'false';
    this.pre.append(this.lines, this.contentDOM);
    bar.append(this.fold, this.language, numbers, copy);
    this.dom.append(bar, this.pre);
    this.refresh();
  }

  private setFolded(folded: boolean) {
    this.pre.hidden = folded;
    this.fold.title = t(folded ? '展开代码' : '折叠代码');
    this.fold.setAttribute('aria-label', this.fold.title);
    this.fold.setAttribute('aria-expanded', String(!folded));
  }

  private refresh() {
    void loadCodeLanguage(this.node.attrs.language, this.view);
    let count = 1;
    const text = this.node.textContent;
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count++;
    if (count === this.lineCount) return;
    this.lineCount = count;
    this.lines.textContent = count > 10000 ? '' : Array.from({ length: count }, (_, index) => index + 1).join('\n');
  }

  update(node: PMNode) {
    if (node.type !== this.node.type || node.attrs.language === 'mermaid') return false;
    if (node.attrs.language !== this.node.attrs.language) this.language.value = node.attrs.language;
    if (this.pre.hidden && (node.textContent !== this.node.textContent || this.view.state.selection.$from.parent === node)) this.setFolded(false);
    if (this.node !== node) { this.node = node; this.refresh(); }
    return true;
  }
  destroy() { this.stopLanguage(); }
  stopEvent(e: Event) { return !!(e.target as HTMLElement).closest?.('.code-bar'); }
  ignoreMutation(mutation: Parameters<NonNullable<NodeView['ignoreMutation']>>[0]) {
    return mutation.type !== 'selection' && !this.contentDOM.contains(mutation.target);
  }
}
export class ImageView implements NodeView {
  dom: HTMLElement; private image: HTMLImageElement;
  constructor(private node: PMNode, _view: PMView, getPos: () => number | undefined, actions: ViewActions) {
    this.dom = document.createElement('span'); this.dom.className = 'image-node'; this.dom.contentEditable = 'false';
    this.image = document.createElement('img'); this.image.alt = node.attrs.alt; this.image.title = node.attrs.title ?? ''; this.image.loading = 'lazy';
    this.image.addEventListener('dblclick', () => { const pos = getPos(); if (pos !== undefined) actions.image(pos); }); this.dom.append(this.image); actions.resolve(node.attrs.src, this.image);
  }
  update(node: PMNode) { if (!node.eq(this.node)) return false; return true; }
  ignoreMutation() { return true; }
}
