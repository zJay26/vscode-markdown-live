import type { Node as PMNode } from '@milkdown/kit/prose/model';
import { Plugin } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { classHighlighter, highlightTree } from '@lezer/highlight';
import { parser as javascript } from '@lezer/javascript';
import { parser as css } from '@lezer/css';
import { parser as html } from '@lezer/html';
import { parser as markdown } from '@lezer/markdown';

const typescript = javascript.configure({ dialect: 'ts' });
const jsx = javascript.configure({ dialect: 'jsx' });
const tsx = javascript.configure({ dialect: 'ts jsx' });
const languages = new Map<string, typeof javascript | typeof markdown>([
  ['js', javascript], ['javascript', javascript], ['jsx', jsx], ['json', javascript],
  ['ts', typescript], ['typescript', typescript], ['tsx', tsx],
  ['html', html], ['css', css], ['md', markdown], ['markdown', markdown],
]);
const python = ['py', 'python'];
const cpp = ['cpp', 'c++', 'c', 'h', 'hpp'];
export const codeLanguages = ['text', 'mermaid', ...languages.keys(), ...python, ...cpp];

// Defer the two grammars not already used by the Markdown source editor.
export async function loadCodeLanguage(name: string, view: EditorView) {
  const language = name.toLowerCase();
  if (languages.has(language)) return;
  const aliases = python.includes(language) ? python : cpp.includes(language) ? cpp : undefined;
  if (!aliases) return;
  try {
    const { parser } = aliases === python ? await import('@lezer/python') : await import('@lezer/cpp');
    if (languages.has(language)) return;
    for (const key of aliases) languages.set(key, parser);
  } catch {
    // A missing chunk should leave the plain code editable.
    return;
  }
  if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta('markdown-live:grammar-loaded', true));
}

// Preserve the editable text, the language and all offsets. Avoid creating thousands
// of DOM spans for pasted bundles, even if the fence has a recognized language.
type Token = { from: number; to: number; classes: string };
// Structural edits and history may move an immutable node without changing its
// source. Keep offsets relative to that block and reuse its parse.
const tokenCache = new WeakMap<PMNode, Token[]>();
function tokens(node: PMNode, pos: number): Decoration[] {
  if (node.type.name !== 'code_block' || node.content.size > 50_000) return [];
  const parser = languages.get(node.attrs.language.toLowerCase());
  if (!parser) return [];
  let ranges = tokenCache.get(node);
  if (!ranges) {
    const parsed: Token[] = [];
    try {
      highlightTree(parser.parse(node.textContent), classHighlighter, (from, to, classes) => {
        if (from < to && parsed.length <= 3000) parsed.push({ from, to, classes });
      });
      ranges = parsed.length > 3000 ? [] : parsed;
    } catch {
      // Rendering is optional. A parser failure must never block an edit.
      ranges = [];
    }
    tokenCache.set(node, ranges);
  }
  return ranges.map(({ from, to, classes }) =>
    Decoration.inline(pos + 1 + from, pos + 1 + to, { class: classes }));
}

function decorate(doc: PMNode) {
  const result: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    result.push(...tokens(node, pos));
    return false;
  });
  return DecorationSet.create(doc, result);
}

export function codeHighlight() {
  return new Plugin<DecorationSet>({
    state: {
      init: (_, { doc }) => decorate(doc),
      apply(tr, prev) {
        if (tr.getMeta('markdown-live:grammar-loaded')) return decorate(tr.doc);
        if (!tr.docChanged) return prev;
        const doc = tr.doc;
        // Once a normal typing transaction is mapped, rebuild syntax only for
        // its enclosing textblock. Fall back on multi-block structural edits.
        if (tr.steps.length !== 1) return decorate(doc);
        let changedBlock: number | undefined;
        let ranges = 0;
        tr.mapping.maps[0].forEach((_a, _b, start, end) => {
          ranges++;
          const left = doc.resolve(start);
          if (left.parent.isTextblock && left.sameParent(doc.resolve(end))) changedBlock = left.before();
        });
        if (ranges !== 1 || changedBlock === undefined) return decorate(doc);
        let mapped = prev.map(tr.mapping, doc);
        const node = doc.nodeAt(changedBlock)!;
        if (node.type.name !== 'code_block') return mapped;
        mapped = mapped.remove(mapped.find(changedBlock, changedBlock + node.nodeSize));
        return mapped.add(doc, tokens(node, changedBlock));
      },
    },
    view(view) {
      let editable = view.editable;
      return { update(next) {
        if (next.editable === editable) return;
        editable = next.editable;
        for (const input of next.dom.querySelectorAll<HTMLInputElement>('.code-bar input')) {
          input.readOnly = !editable;
          if (!editable) input.blur();
        }
      } };
    },
    props: { decorations(state) { return this.getState(state); } },
  });
}
