import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkStringify, { type Options as RemarkStringifyOptions } from 'remark-stringify';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkFrontmatter from 'remark-frontmatter';
import remarkPandocDiv from './pandoc-div';
import { defaultHandlers } from 'mdast-util-to-markdown';
import { minimalEdit } from '../shared/protocol';
import { mergeText } from '../shared/diff';
import { detectStyle, type MarkdownStyle } from './style';
import { itemBlocks, needsBlank, needsEntity, prepare, settleMarks } from './marks';
import { renderTable, cellSource } from './table-source';

export interface Ast { type: string; children?: Ast[]; value?: string; position?: { start: { offset: number }; end: { offset: number } }; _id?: string; [key: string]: any }
// Build each pipeline from scratch. Reusing one with `processor().use(plugin, options)`
// merges into the options object they share, so one style would leak into another.
const pipeline = (options: RemarkStringifyOptions) => unified().use(remarkParse).use(remarkGfm).use(remarkMath)
  .use(remarkFrontmatter, ['yaml', 'toml']).use(remarkPandocDiv).use(remarkStringify, { fences: true, listItemIndent: 'one', ...options });
const processor = pipeline({ bullet: '-' });
export function parse(source: string): Ast {
  const root = processor.parse(source) as unknown as Ast;
  // Micromark skips the leading BOM before it starts counting offsets.
  if (source.startsWith('\uFEFF')) {
    const shift = (node: Ast) => {
      if (node.position) {
        const { start, end } = node.position;
        node.position = { start: { ...start, offset: start.offset + 1 }, end: { ...end, offset: end.offset + 1 } };
      }
      node.children?.forEach(shift);
    };
    shift(root);
  }
  return root;
}
const serializers = new WeakMap<MarkdownStyle, ReturnType<typeof pipeline>>();
function serializerFor(style: MarkdownStyle) {
  let result = serializers.get(style);
  if (!result) {
    const { spaceBreak, ...options } = style;
    result = pipeline({ ...options, handlers: {
      break: (...args: Parameters<typeof defaultHandlers.break>) => {
        const value = defaultHandlers.break(...args);
        // Two spaces on a line of their own would be a blank line.
        return spaceBreak && value === '\\\n' && !/[\r\n]/.test(args[3].before) ? '  \n' : value;
      },
    } });
    serializers.set(style, result);
  }
  return result;
}
export function stringify(ast: Ast, style?: MarkdownStyle): string {
  return (style ? serializerFor(style) : processor).stringify(ast as any).replace(/\n$/, '');
}
export function semantic(ast: Ast): string {
  return JSON.stringify(ast, (key, value) => ['position', '_id', 'data'].includes(key) ? undefined : value);
}
/** Same construct with the same attributes; only the content may differ. */
function meta(ast: Ast): string {
  const { children, value, ...rest } = ast; return semantic(rest as Ast);
}
const plainWords = /^[\p{L}\p{M}\p{N}]+(?: +[\p{L}\p{M}\p{N}]+)*$/u;

/**
 * What a reader sees. A bare URL that Markdown links by itself counts as its
 * text, so typing one never has to be written as `http\://` or `<http://…>`.
 */
function meaning(ast: Ast) {
  let links = 0;
  const flat = (node: Ast): Ast => {
    if (!node.children) return node;
    const children: Ast[] = [];
    for (let child of node.children) {
      if (child.type === 'link') {
        links++;
        const only = child.children?.length === 1 && child.children[0].type === 'text' ? child.children[0].value! : undefined;
        if (only && !child.title && [only, 'http://' + only, 'mailto:' + only].includes(child.url)) child = { type: 'text', value: only };
      }
      const last = children.at(-1);
      if (child.type === 'text' && last?.type === 'text') children[children.length - 1] = { type: 'text', value: last.value! + child.value! };
      else children.push(child.type === 'text' ? { type: 'text', value: child.value } : flat(child));
    }
    return { ...node, children };
  };
  return { value: semantic(flat(ast)), links };
}
type Meaning = ReturnType<typeof meaning>;
const matches = (actual: Meaning, wanted: Meaning) => actual.value === wanted.value && actual.links >= wanted.links;

/** `escape` quotes typed punctuation, `syntax` asks for a semantic comparison. */
interface Check { syntax: boolean; escape: boolean }
const containers = new Set(['list', 'listItem', 'blockquote']);

/** Keep the source as the storage model. AST serialization is only a fallback for changed structures. */
export class SourceDocument {
  readonly ast: Ast;
  readonly originals = new Map<string, Ast>();
  readonly baselines = new Map<string, Ast>();
  readonly style: MarkdownStyle;
  /** Asterisks work where underscores do not: inside words and next to them. */
  private readonly stars: MarkdownStyle;
  private readonly rendered = new WeakMap<Ast, string>();
  private readonly generated = new WeakMap<Ast, string>();
  private readonly blockIndices = new Map<string, number>();
  private readonly labels: string;
  readonly eol: string;
  constructor(readonly text: string) {
    this.eol = text.includes('\r\n') ? '\r\n' : '\n';
    this.ast = parse(text);
    this.style = detectStyle(this.ast, text);
    this.stars = { ...this.style, emphasis: '*', strong: '*' };
    let id = 0;
    const labels = new Set<string>();
    const visit = (node: Ast) => {
      node._id = `n${id++}`; this.originals.set(node._id, node); node.children?.forEach(visit);
      if (node.type === 'definition') labels.add(`[${node.label}]: x`);
      if (node.type === 'footnoteDefinition') labels.add(`[^${node.label}]: x`);
    };
    this.ast.children?.forEach((node, index) => { visit(node); this.blockIndices.set(node._id!, index); });
    this.labels = [...labels].join('\n\n');
  }
  setBaseline(ast: Ast) {
    const visit = (n: Ast) => { if (n._id) this.baselines.set(n._id, n); n.children?.forEach(visit); };
    ast.children?.forEach(visit);
  }
  raw(ast: Ast): string { return this.text.slice(ast.position!.start.offset, ast.position!.end.offset); }
  /** What every further line of a block starting at this offset begins with. */
  prefix(offset: number): string {
    const start = this.text.lastIndexOf('\n', offset - 1) + 1;
    return this.text.slice(start, offset).replace('\uFEFF', '').replace(/[^>\s]/g, ' ');
  }
  render(next: Ast): string {
    const cached = this.rendered.get(next);
    if (cached !== undefined) return cached;
    const original = next._id && this.originals.get(next._id);
    const baseline = next._id && this.baselines.get(next._id);
    // A block lifted out of a quote or a list leaves their line prefixes behind.
    const text = !original || !baseline ? this.generate(next)
      : this.blockIndices.has(next._id!) || !this.raw(original).includes('\n') ? this.update(original, baseline, next)
        : this.place(next, '');
    this.rendered.set(next, text);
    return text;
  }
  private update(original: Ast, baseline: Ast, next: Ast): string {
    const check: Check = { syntax: false, escape: false };
    const text = this.patch(original, baseline, next, check);
    // A local splice can change syntax across node boundaries. An edit to
    // ordinary words in an otherwise plain cell needn't reparse a whole table.
    if (!check.syntax) return text;
    const canonical = this.generate(next);
    if (text === canonical) return text;
    // Brackets may name a definition elsewhere in the document.
    const context = this.labels && canonical.includes('[') ? '\n\n' + this.labels : '';
    const wanted = meaning(parse(canonical + context));
    const good = (candidate: string) => matches(meaning(parse(candidate + context)), wanted);
    if (good(text)) return text;
    const escaped = this.patch(original, baseline, next, { syntax: false, escape: true });
    if (escaped !== text && good(escaped)) return escaped;
    for (const nextFirst of [false, true]) {
      const merged = mergeText(this.generate(baseline), this.raw(original), canonical, nextFirst);
      if (merged !== undefined && good(merged)) return merged;
    }
    return canonical;
  }
  /** Write a node without its source, in the style of the rest of the document. */
  generate(node: Ast): string {
    const cached = this.generated.get(node);
    if (cached !== undefined) return cached;
    const ready = prepare(node);
    let text = stringify(ready, this.style);
    // `_` cannot open or close inside a word, and runs of it are ambiguous.
    if (text.includes('_') && (this.style.emphasis === '_' || this.style.strong === '_')) {
      const plain = stringify(ready, this.stars);
      if (plain !== text && !matches(meaning(parse(text)), meaning(parse(plain)))) text = plain;
    }
    // CommonMark cannot close `**` between punctuation and a letter, which is
    // ordinary in Chinese text. The serializer would write `&#x8BF7;` instead.
    if (needsEntity(text)) {
      const settled = settleMarks(ready);
      for (const style of [this.style, this.stars]) {
        const next = stringify(settled, style);
        if (needsEntity(next) < needsEntity(text)) text = next;
      }
    }
    text = this.tidy(text).replace(/\r\n|\r|\n/g, this.eol);
    this.generated.set(node, text);
    return text;
  }
  /** Drop defensive escapes that do not change how this block is read. */
  private tidy(text: string): string {
    const found = [...text.matchAll(/\\(?=[_*~&<>[\]:@])|<(?:https?:\/\/|[\w.+-]+@)[^\s<>]+>/g)];
    if (!found.length || found.length > 200 || text.length > 20000) return text;
    const context = this.labels && text.includes('[') ? '\n\n' + this.labels : '';
    const wanted = meaning(parse(text + context));
    let budget = 24;
    const keep = new Set(found.map(m => m.index));
    const build = () => {
      let result = '', cursor = 0;
      for (const m of found) {
        if (keep.has(m.index)) continue;
        result += text.slice(cursor, m.index) + (m[0] === '\\' ? '' : m[0].slice(1, -1));
        cursor = m.index + m[0].length;
      }
      return result + text.slice(cursor);
    };
    const drop = (part: typeof found) => {
      if (!part.length || budget-- <= 0) return;
      for (const m of part) keep.delete(m.index);
      if (matches(meaning(parse(build() + context)), wanted)) return;
      for (const m of part) keep.add(m.index);
      if (part.length === 1) return;
      const half = part.length >> 1;
      drop(part.slice(0, half)); drop(part.slice(half));
    };
    drop(found);
    return build();
  }
  private patch(original: Ast, before: Ast, after: Ast, check: Check, inTable = false, onlyText = false): string {
    if (before === after || semantic(before) === semantic(after)) return this.raw(original);
    if (meta(before) === meta(after)) {
      if (before.type === 'text' && typeof before.value === 'string' && before.value === original.value && typeof after.value === 'string') {
        const raw = this.raw(original), [edit] = minimalEdit(before.value, after.value);
        // The untouched side can contain entities or blockquote/list prefixes.
        // Anchor the edit at the side whose decoded and raw offsets still agree.
        if (edit) {
          let start = -1;
          if (raw.startsWith(before.value.slice(0, edit.to))) start = edit.from;
          else if (raw.endsWith(before.value.slice(edit.from))) start = raw.length - (before.value.length - edit.from);
          if (start >= 0) {
            if (!(onlyText && raw === before.value && plainWords.test(raw) && plainWords.test(after.value))) check.syntax = true;
            let insert = edit.text;
            if (check.escape) insert = insert.replace(/([\\`*_\[\]<>])/g, (_, ch) => ch === '_' && raw.includes('_') ? ch : `\\${ch}`);
            insert = insert.replace(/\r\n|\r|\n/g, this.eol);
            if (inTable) insert = insert.replace(/\|/g, '\\|');
            return raw.slice(0, start) + insert + raw.slice(start + edit.to - edit.from);
          }
        }
      }
      const a = original.children, b = before.children, c = after.children;
      if (a && b && c && a.length === b.length && b.length === c.length && a.every(n => n.position) &&
          b.every((n, i) => n.type === c[i].type && (!n._id || !containers.has(before.type) || n._id === c[i]._id))) {
        let result = '', cursor = original.position!.start.offset;
        for (let i = 0; i < a.length; i++) {
          const onlyText = a.length === 1 && ['paragraph', 'heading', 'tableCell'].includes(original.type) && original.type === before.type;
          result += this.text.slice(cursor, a[i].position!.start.offset) + this.patch(a[i], b[i], c[i], check, inTable || before.type === 'table', onlyText);
          cursor = a[i].position!.end.offset;
        }
        return result + this.text.slice(cursor, original.position!.end.offset);
      }
    }
    check.syntax = true;
    if (original.type === 'table' && after.type === 'table') return renderTable(this, original, before, after) ?? this.generate(after);
    if (original.type === 'tableCell') return cellSource(this, original, after);
    return this.container(original, before, after, check) ?? this.merge(original, before, after, inTable);
  }
  /** Keep the author's spelling wherever the edit did not touch it. */
  private merge(original: Ast, before: Ast, after: Ast, inTable = false): string {
    const pipes = (text: string) => inTable ? text.replace(/(?<!\\)\|/g, '\\|') : text;
    const next = pipes(this.generate(after));
    return mergeText(pipes(this.generate(before)), this.raw(original), next) ?? next;
  }
  /** Lists, items and quotes: untouched children keep their exact source. */
  private container(original: Ast, before: Ast, after: Ast, check: Check): string | undefined {
    if (!containers.has(original.type) || after.type !== original.type || !!original.ordered !== !!after.ordered) return;
    const source = original.children ?? [], base = before.children ?? [], next = itemBlocks(after);
    if (!source.length || !next.length || source.length !== base.length) return;
    const start = (n: Ast) => n.position!.start.offset, end = (n: Ast) => n.position!.end.offset;
    const index = new Map(base.map((n, i) => [n._id, i]));
    const isList = original.type === 'list', prefix = this.prefix(start(source[0]));
    let result = this.text.slice(start(original), start(source[0]));
    if (original.type === 'listItem' && before.checked !== after.checked)
      result = result.replace(/\[[ \txX]\][ \t]+$/, '') + (after.checked === null ? '' : after.checked ? '[x] ' : '[ ] ');
    const gap = source.length > 1 ? this.text.slice(end(source[0]), start(source[1])) : undefined;
    const number = isList && after.ordered ? this.numbering(source, after.start ?? 1) : undefined;
    let last = -1, count = 0;
    next.forEach((child, i) => {
      const at = child._id ? index.get(child._id) : undefined;
      const own = at === undefined ? prefix : this.prefix(start(source[at]));
      if (i && at !== undefined && at === last + 1) result += this.text.slice(end(source[last]), start(source[at]));
      else if (i) {
        const blank = isList ? gap ? (gap.match(/\n/g)?.length ?? 0) > 1 : after.spread
          : original.type === 'blockquote' || after.spread || needsBlank(next[i - 1], child);
        result += this.eol + (blank ? own.trimEnd() + this.eol : '') + own;
      }
      const position = number ? count = number(at, count) : 0;
      if (at !== undefined) {
        const text = this.patch(source[at], base[at], child, check);
        result += number ? renumber(text, position, own) : text;
      } else result += isList ? this.item(source[0], child, position, prefix) : this.place(child, prefix);
      last = at ?? -2;
    });
    return result;
  }
  /** `1. 1. 1.` stays that way, `1. 2. 3.` is renumbered, anything else is left alone. */
  private numbering(source: Ast[], first: number) {
    const numbers = source.map(item => parseInt(this.raw(item), 10));
    if (numbers.length > 1 && numbers.every(n => n === numbers[0])) return () => numbers[0];
    if (numbers.every((n, i) => n === numbers[0] + i)) {
      let next = first;
      return () => next++;
    }
    return (at: number | undefined, previous: number) => at === undefined ? previous + 1 : numbers[at];
  }
  private item(sibling: Ast, item: Ast, number: number, prefix: string): string {
    const [, marker, space] = /^([-+*]|\d{1,9}[.)])([ \t]*)/.exec(this.raw(sibling)) ?? ['', this.style.bullet, ' '];
    const lead = (number ? number + marker.at(-1)! : /\d/.test(marker) ? '0' + marker.at(-1)! : marker) + (/^ {1,4}$/.test(space) ? space : ' ');
    const inner = prefix + ' '.repeat(lead.length);
    const box = typeof item.checked !== 'boolean' ? '' : item.checked ? '[x] ' : '[ ] ';
    const blocks = itemBlocks(item), parts = blocks.map(child => this.place(child, inner));
    return (lead + box + parts.reduce((text, part, i) => {
      const blank = item.spread || needsBlank(blocks[i - 1], blocks[i]);
      return text + this.eol + (blank ? inner.trimEnd() + this.eol : '') + inner + part;
    })).trimEnd();
  }
  /** Source for a block that lands behind `prefix`, reusing its text if it already lines up. */
  private place(node: Ast, prefix: string): string {
    const original = node._id && this.originals.get(node._id), baseline = node._id && this.baselines.get(node._id);
    if (original && baseline && semantic(baseline) === semantic(node)) {
      const [first, ...rest] = this.raw(original).split('\n'), old = this.prefix(original.position!.start.offset);
      // A lazy line without the old prefix has no certain depth.
      if (rest.every(line => !line.trim() || line.startsWith(old.trimEnd())))
        return [first, ...rest.map(line => line.startsWith(old) ? prefix + line.slice(old.length) : prefix.trimEnd() + line.slice(old.trimEnd().length))].join('\n');
    }
    return this.generate(node).split(this.eol).map((line, i) => i ? line ? prefix + line : prefix.trimEnd() : line).join(this.eol);
  }
  serialize(root: Ast, ranges?: { from: number; to: number }[]): string {
    const old = this.ast.children ?? [], next = root.children ?? [];
    const bomLength = this.text.startsWith('\uFEFF') ? 1 : 0;
    if (!old.length && next.length === 1 && next[0].type === 'paragraph' && !next[0].children?.length) {
      ranges?.push({ from: bomLength, to: this.text.length });
      return this.text;
    }
    let result = this.text.slice(0, old[0]?.position?.start.offset ?? bomLength);
    for (let i = 0; i < next.length; i++) {
      const from = result.length;
      const text = this.render(next[i]);
      // At the very top `---` would open front matter.
      result += !i && next[i].type === 'thematicBreak' && !next[i]._id && text === '---' ? '***' : text;
      ranges?.push({ from, to: result.length });
      const index = next[i]._id ? this.blockIndices.get(next[i]._id!) ?? -1 : -1;
      if (i < next.length - 1) {
        result += index >= 0 && old[index + 1] && old[index + 1]._id === next[i + 1]._id
          ? this.text.slice(old[index].position!.end.offset, old[index + 1].position!.start.offset)
          : this.eol + this.eol;
      } else if (!old.length) result += this.text.slice(bomLength) || this.eol;
      else result += next[i]._id === old.at(-1)!._id ? this.text.slice(old.at(-1)!.position!.end.offset) : this.eol;
    }
    return result;
  }
}

/** A wider number moves the content of an item, so its further lines follow. */
function renumber(text: string, number: number, prefix: string): string {
  const old = /^\d{1,9}/.exec(text)?.[0];
  if (old === undefined || +old === number) return text;
  const delta = String(number).length - old.length;
  const lines = text.slice(old.length).split('\n');
  return number + lines.map((line, i) => {
    if (!i || !delta || !line.startsWith(prefix) || !line.trim()) return line;
    const rest = line.slice(prefix.length);
    return prefix + (delta > 0 ? ' '.repeat(delta) + rest : rest.replace(new RegExp(`^ {0,${-delta}}`), ''));
  }).join('\n');
}
