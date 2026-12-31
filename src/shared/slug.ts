/** GitHub's heading anchors. Pass one map per document to number duplicates. */
export function slugger() {
  const used = new Set<string>(), suffixes = new Map<string, number>();
  return (text: string) => {
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\s-]/gu, '').replace(/\s/g, '-');
    let slug = base, suffix = suffixes.get(base) ?? 0;
    while (used.has(slug)) slug = `${base}-${++suffix}`;
    suffixes.set(base, suffix);
    used.add(slug);
    return slug;
  };
}
/** Headings of a file that is not open in the editor. Fenced code is skipped. */
export function headingSlugs(text: string) {
  const slug = slugger(), result: { text: string; slug: string }[] = [];
  let fence = '';
  for (const line of text.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = ''; continue; }
    if (mark) { fence = mark; continue; }
    const heading = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const plain = heading.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '');
    result.push({ text: plain, slug: slug(plain) });
  }
  return result;
}
