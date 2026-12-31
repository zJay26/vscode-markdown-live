import type { Node as PMNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type NodeView } from '@milkdown/kit/prose/view';
import { schema } from '../core/schema';
import { onLanguageChange, t } from './i18n';
import './html-view.css';

const tags = new Set(('a abbr b bdi bdo big blockquote br caption center cite code col colgroup dd del details dfn div dl dt em figcaption figure '
  + 'h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p picture pre q rp rt ruby s samp section small span strike strong sub summary sup table tbody td tfoot th thead tr tt u ul var').split(' '));
/** Dropped with everything inside. Other unknown tags only lose the tag. */
const dropped = new Set('script style iframe object embed template noscript form input button select textarea svg math audio video link meta base title head'.split(' '));
const attributes = new Set('align valign width height alt title colspan rowspan open start lang dir'.split(' '));

/**
 * Rebuild the markup from an allowlist instead of cleaning the parsed nodes.
 * The parser runs in an inert document, so nothing loads or executes there,
 * and neither classes, ids, styles nor event handlers reach the editor.
 */
export function safeHtml(source: string, resolve: (path: string, image: HTMLImageElement) => void): DocumentFragment | undefined {
  const parsed = new DOMParser().parseFromString(source, 'text/html');
  let visible = false;
  const copy = (from: Node, to: Node) => {
    for (const child of from.childNodes) {
      if (child instanceof Text) { if (child.data.trim()) visible = true; to.appendChild(document.createTextNode(child.data)); continue; }
      if (!(child instanceof Element)) continue;
      const name = child.localName;
      if (dropped.has(name)) continue;
      if (!tags.has(name)) { copy(child, to); continue; }
      const element = document.createElement(name);
      for (const { name: key, value } of child.attributes) if (attributes.has(key)) element.setAttribute(key, value);
      if (name === 'a') {
        const href = child.getAttribute('href') ?? '';
        if (/^(?:https?:|mailto:|#|[^:]*$)/i.test(href)) element.setAttribute('href', href);
      }
      if (name === 'img') {
        const image = element as HTMLImageElement, path = child.getAttribute('src') ?? '';
        visible = true; to.appendChild(image);
        if (path) resolve(path, image);
        continue;
      }
      if (name === 'hr') visible = true;
      to.appendChild(element); copy(child, element);
    }
  };
  const result = document.createDocumentFragment();
  copy(parsed.body, result);
  return visible ? result : undefined;
}

const opening = /^\s*<details\b[^>]*>\s*(?:<summary\b[^>]*>([\s\S]*?)<\/summary>\s*)?$/i;
const closing = /^\s*<\/details>\s*$/i;
const foldKey = new PluginKey<Set<number>>('details');
export const isDetails = (node: PMNode) => node.type === schema.nodes.opaque && opening.test(node.attrs.raw);

/** Folding is a view preference. It never writes `open` into the document. */
export function detailsPlugin() {
  return new Plugin<Set<number>>({
    key: foldKey,
    state: {
      init: () => new Set(),
      apply(tr, folded) {
        const toggled = tr.getMeta(foldKey) as number | undefined;
        if (!tr.docChanged && toggled === undefined) return folded;
        const next = new Set<number>();
        for (const pos of folded) {
          const mapped = tr.mapping.mapResult(pos), node = mapped.deletedAfter ? null : tr.doc.nodeAt(mapped.pos);
          if (node && isDetails(node)) next.add(mapped.pos);
        }
        if (toggled !== undefined && !next.delete(toggled)) next.add(toggled);
        return next;
      },
    },
    props: {
      decorations(state) {
        const folded = foldKey.getState(state)!;
        if (!folded.size) return null;
        const result: Decoration[] = [];
        for (const pos of folded) {
          const $pos = state.doc.resolve(pos);
          let depth = 0, at = pos, end = -1;
          const inside: [number, number][] = [];
          for (let i = $pos.index(); i < $pos.parent.childCount; i++) {
            const node = $pos.parent.child(i);
            if (isDetails(node)) depth++;
            else if (node.type === schema.nodes.opaque && closing.test(node.attrs.raw) && --depth === 0) { end = at; break; }
            if (at !== pos) inside.push([at, at + node.nodeSize]);
            at += node.nodeSize;
          }
          if (end < 0) continue;
          result.push(Decoration.node(pos, pos + state.doc.nodeAt(pos)!.nodeSize, { class: 'details-folded' }));
          for (const [from, to] of inside) result.push(Decoration.node(from, to, { class: 'details-hidden' }));
        }
        return DecorationSet.create(state.doc, result);
      },
    },
  });
}
/** Reveal a position that a search or the outline is about to show. */
export function unfoldAt(state: import('@milkdown/kit/prose/state').EditorState, pos: number) {
  const folded = foldKey.getState(state);
  if (!folded?.size) return;
  for (const start of [...folded].sort((a, b) => b - a)) {
    const $start = state.doc.resolve(start);
    if (start < pos && pos < $start.end()) return state.tr.setMeta(foldKey, start).setMeta('addToHistory', false);
  }
}

export class HtmlView implements NodeView {
  dom: HTMLElement;
  private stop?: () => void;
  constructor(node: PMNode, view: import('@milkdown/kit/prose/view').EditorView, getPos: () => number | undefined, resolve: (path: string, image: HTMLImageElement) => void) {
    const raw: string = node.attrs.raw, inline = node.isInline;
    const details = !inline && node.attrs.label === 'HTML 源码' && opening.exec(raw);
    const preview = !details && (inline ? /^<img\b/i.test(raw) : node.attrs.label === 'HTML 源码') ? safeHtml(raw, resolve) : undefined;
    if (details) {
      this.dom = document.createElement('div'); this.dom.className = 'details-line';
      const toggle = document.createElement('button'), label = document.createElement('span');
      toggle.type = 'button'; toggle.className = 'details-toggle';
      toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4 6 4 4 4-4"/></svg>';
      toggle.onmousedown = event => event.preventDefault();
      toggle.onclick = event => { event.stopPropagation(); const pos = getPos(); if (pos !== undefined) view.dispatch(view.state.tr.setMeta(foldKey, pos).setMeta('addToHistory', false)); };
      const summary = details[1] ? safeHtml(details[1], resolve) : undefined;
      const refresh = () => { toggle.title = t('折叠或展开'); toggle.setAttribute('aria-label', toggle.title); if (!summary) label.textContent = t('详情'); };
      if (summary) label.append(summary);
      refresh(); this.stop = onLanguageChange(refresh);
      label.className = 'opaque details-summary';
      this.dom.append(toggle, label);
    } else if (preview) {
      this.dom = document.createElement(inline ? 'span' : 'div');
      // `opaque` keeps the click that opens the source.
      this.dom.className = inline ? 'opaque-inline html-inline' : 'opaque html-block';
      this.dom.append(preview);
      const refresh = () => { this.dom.title = t('HTML · 点击编辑源码'); };
      refresh(); this.stop = onLanguageChange(refresh);
    } else if (inline) {
      this.dom = document.createElement('code'); this.dom.className = 'opaque-inline'; this.dom.textContent = raw;
    } else {
      this.dom = document.createElement('pre'); this.dom.className = 'opaque'; this.dom.dataset.label = node.attrs.label; this.dom.textContent = raw;
      const refresh = () => { this.dom.dataset.label = t(node.attrs.label); this.dom.dataset.hint = t('点击编辑'); };
      refresh(); this.stop = onLanguageChange(refresh);
      if (closing.test(raw)) this.dom.classList.add('details-end');
    }
    this.dom.contentEditable = 'false';
    // VS Code opens any link clicked in a webview. Here a click opens the
    // source, and Ctrl+click is handled with the other links of the document.
    this.dom.addEventListener('click', event => {
      if ((event.target as Element).closest('a')) { event.preventDefault(); event.stopPropagation(); }
    });
  }
  ignoreMutation() { return true; }
  destroy() { this.stop?.(); }
}
