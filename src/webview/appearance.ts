import type { Theme } from '../shared/protocol';
import './appearance.css';

type Kind = 'light' | 'dark';
let theme: Theme = 'auto';
let shown: Kind | undefined;
const listeners = new Set<() => void>();

/** The kind of the VS Code theme. The browser preview has none and is light. */
function hostKind(): Kind {
  const { classList } = document.body;
  return classList.contains('vscode-dark') || (classList.contains('vscode-high-contrast') && !classList.contains('vscode-high-contrast-light')) ? 'dark' : 'light';
}
function apply() {
  const host = hostKind(), next = theme === 'auto' ? host : theme, root = document.documentElement;
  // Keep the colors of the user's own theme while it already has the right kind.
  if (next === host) delete root.dataset.palette; else root.dataset.palette = next;
  if (next === shown) return;
  shown = next; root.dataset.appearance = next;
  for (const listener of [...listeners]) listener();
}
export function appearance(): Kind { if (!shown) apply(); return shown!; }
export function onAppearanceChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setTheme(next: Theme) { theme = next; apply(); }
/** The first click always changes what is on screen; the third follows VS Code again. */
export function nextTheme(): Theme {
  const host = hostKind(), other = host === 'dark' ? 'light' : 'dark';
  return theme === 'auto' ? other : theme === other ? host : 'auto';
}
new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ['class'] });
