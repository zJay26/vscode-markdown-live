import type { Node as PMNode } from '@milkdown/kit/prose/model';
import { Plugin, type PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import type { SearchMatch } from '../core/search';

const limit = 2000;
function highlight(match: SearchMatch, current: boolean) {
  return Decoration.inline(match.from, match.to, {
    class: current ? 'search-match search-match-current' : 'search-match',
  }, { current });
}

/**
 * getMatches reuses the same array for the same document, query and options,
 * and returns no hits when Find is closed. Keep a fixed window until the user
 * leaves it, so stepping through matches changes only two decorations.
 */
export function searchHighlight(
  key: PluginKey, getMatches: (doc: PMNode) => SearchMatch[], getActive: () => number,
) {
  let window: { doc: PMNode; matches: SearchMatch[]; start: number; end: number; active: number; set: DecorationSet } | undefined;
  return new Plugin({ key, props: { decorations({ doc }) {
    const matches = getMatches(doc);
    if (!matches.length) {
      window = undefined;
      return DecorationSet.empty;
    }
    const index = getActive();
    const active = index >= 0 && index < matches.length ? index : -1;
    if (window?.doc === doc && window.matches === matches &&
        (active === -1 || (active >= window.start && active < window.end))) {
      const previous = window.active;
      if (active === previous) return window.set;
      const changed = [previous, active].filter(i => i >= 0);
      window.set = window.set
        .remove(changed.map(i => highlight(matches[i], i === previous)))
        .add(doc, changed.map(i => highlight(matches[i], i === active)));
      window.active = active;
      return window.set;
    }
    const start = Math.max(0, Math.min(matches.length - limit, active - limit / 2));
    const end = Math.min(matches.length, start + limit);
    const set = DecorationSet.create(doc, matches.slice(start, end).map((match, i) => highlight(match, start + i === active)));
    window = { doc, matches, start, end, active, set };
    return set;
  } } });
}
