export interface LocalLink { from: number; to: number; path: string; fragment: string }

const blank = (text: string) => text.replace(/[^\r\n]/g, ' ');
/** Same length as the source, with everything that is not live Markdown erased. */
function live(text: string) {
  let fence = '';
  const lines = text.split(/(?<=\n)/).map(line => {
    const mark = /^[ \t>]*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.slice(line.indexOf(mark) + mark.length).trim()) fence = ''; return blank(line); }
    if (mark && !(mark[0] === '`' && line.slice(line.indexOf(mark) + mark.length).includes('`'))) { fence = mark; return blank(line); }
    return line;
  });
  return lines.join('').replace(/<!--[\s\S]*?-->/g, blank).replace(/\$\$[\s\S]*?\$\$/g, blank)
    .replace(/(?<![`\\])(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g, blank);
}
/** Links and images that point into the workspace, with the offsets of their targets. */
export function localLinks(text: string): LocalLink[] {
  const source = live(text), links: LocalLink[] = [];
  const add = (from: number, raw: string) => {
    if (!raw || /^(?:[a-z][\w+.-]*:|\/\/)/i.test(raw) || /[{}$]/.test(raw)) return;
    let target: string;
    try { target = decodeURIComponent(raw.replace(/\\([!-/:-@[-`{-~])/g, '$1')); } catch { return; }
    const hash = target.indexOf('#');
    links.push({ from, to: from + raw.length, path: (hash < 0 ? target : target.slice(0, hash)).replace(/\?.*$/, ''), fragment: hash < 0 ? '' : target.slice(hash + 1) });
  };
  for (const pattern of [
    /(?<!\\)\]\([ \t]*(?:<([^<>\r\n]*)>|((?:\\.|\([^\s()]*\)|[^\s()<\\])+))(?=[ \t]*\)|[ \t]+["'(])/dg,
    /^[ \t>]{0,12}\[[^\]\r\n]+\]:[ \t]*(?:<([^<>\r\n]*)>|(\S+))/dgm,
    /<(?:img|a|source)\b[^>]*?\s(?:src|href)=(?:"([^"\r\n]*)"|'([^'\r\n]*)')/dgi,
  ]) for (const match of source.matchAll(pattern)) {
    const group = match[1] !== undefined ? 1 : 2;
    const [from] = (match as unknown as { indices: [number, number][] }).indices[group];
    // Footnote definitions look like link definitions.
    if (!/^[ \t>]*\[\^/.test(match[0])) add(from, match[group] ?? '');
  }
  return links.sort((a, b) => a.from - b.from);
}
/** Renderers disagree about punctuation in anchors, so it does not count. */
export const anchorKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
