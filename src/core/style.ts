import type { Ast } from './markdown';

/** How this document's author spells constructs that have several spellings. */
export interface MarkdownStyle {
  bullet: '-' | '*' | '+';
  bulletOrdered: '.' | ')';
  incrementListMarker: boolean;
  emphasis: '*' | '_';
  strong: '*' | '_';
  fence: '`' | '~';
  rule: '*' | '-' | '_';
  setext: boolean;
  spaceBreak: boolean;
}
const defaults: MarkdownStyle = {
  bullet: '-', bulletOrdered: '.', incrementListMarker: true, emphasis: '*', strong: '*',
  fence: '`', rule: '*', setext: false, spaceBreak: false,
};

/** Majority vote over the source, so new content matches what is already there. */
export function detectStyle(root: Ast, text: string): MarkdownStyle {
  const votes = new Map<string, Map<unknown, number>>();
  const vote = (key: keyof MarkdownStyle, value: unknown) => {
    const row = votes.get(key) ?? new Map<unknown, number>();
    row.set(value, (row.get(value) ?? 0) + 1); votes.set(key, row);
  };
  const visit = (node: Ast) => {
    const from = node.position?.start.offset ?? -1;
    const at = text[from];
    switch (node.type) {
      case 'list': {
        const markers = (node.children ?? []).map(item => text.slice(item.position!.start.offset, item.position!.start.offset + 11));
        if (!node.ordered) { if (/^[-*+]/.test(at)) vote('bullet', at); break; }
        const parts = markers.map(m => /^(\d{1,9})([.)])/.exec(m));
        if (parts[0]) vote('bulletOrdered', parts[0][2]);
        if (parts.length > 1 && parts[0] && parts[1]) vote('incrementListMarker', parts[0][1] !== parts[1][1]);
        break;
      }
      case 'emphasis': if (at === '*' || at === '_') vote('emphasis', at); break;
      case 'strong': if (at === '*' || at === '_') vote('strong', at); break;
      case 'code': if (at === '`' || at === '~') vote('fence', at); break;
      case 'thematicBreak': if (at === '*' || at === '-' || at === '_') vote('rule', at); break;
      case 'heading': if (node.depth < 3) vote('setext', at !== '#'); break;
      case 'break': vote('spaceBreak', at !== '\\'); break;
    }
    node.children?.forEach(visit);
  };
  visit(root);
  const result = { ...defaults } as Record<string, unknown>;
  for (const [key, row] of votes) {
    let best = -1;
    for (const [value, count] of row) if (count > best) { best = count; result[key] = value; }
  }
  return result as unknown as MarkdownStyle;
}
