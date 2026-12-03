import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkFrontmatter from 'remark-frontmatter';
import remarkPandocDiv from './pandoc-div';
import { minimalEdit } from '../shared/protocol';

export interface Ast { type: string; children?: Ast[]; value?: string; position?: { start: { offset: number }; end: { offset: number } }; _id?: string; [key: string]: any }
const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkFrontmatter, ['yaml', 'toml']).use(remarkPandocDiv).use(remarkStringify, { bullet: '-', fences: true, listItemIndent: 'one' });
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
export function stringify(ast: Ast, options?: {bullet?: '-'|'+'|'*'}): string { return (options ? processor().use(remarkStringify,{bullet:'-',fences:true,listItemIndent:'one',...options}) : processor).stringify(ast as any).replace(/\n$/, ''); }
export function semantic(ast: Ast): string {
  return JSON.stringify(ast, (key, value) => ['position', '_id', 'data'].includes(key) ? undefined : value);
}
function meta(ast: Ast): string {
  const { children, value, ...rest } = ast; return semantic(rest as Ast);
}
const plainWords = /^[\p{L}\p{M}\p{N}]+(?: +[\p{L}\p{M}\p{N}]+)*$/u;

/** Keep the source as the storage model. AST serialization is only a fallback for changed structures. */
export class SourceDocument {
  readonly ast: Ast;
  readonly originals = new Map<string, Ast>();
  readonly baselines = new Map<string, Ast>();
  private readonly rendered = new WeakMap<Ast, string>();
  private readonly blockIndices = new Map<string, number>();
  readonly eol: string;
  constructor(readonly text: string) {
    this.eol = text.includes('\r\n') ? '\r\n' : '\n';
    this.ast = parse(text);
    let id = 0;
    const visit = (node: Ast) => { node._id = `n${id++}`; this.originals.set(node._id, node); node.children?.forEach(visit); };
    this.ast.children?.forEach((node, index) => { visit(node); this.blockIndices.set(node._id!, index); });
  }
  setBaseline(ast: Ast) {
    const visit = (n: Ast) => { if (n._id) this.baselines.set(n._id, n); n.children?.forEach(visit); };
    ast.children?.forEach(visit);
  }
  raw(ast: Ast): string { return this.text.slice(ast.position!.start.offset, ast.position!.end.offset); }
  render(next: Ast): string {
    const cached = this.rendered.get(next);
    if (cached !== undefined) return cached;
    const original = next._id && this.originals.get(next._id);
    const baseline = next._id && this.baselines.get(next._id);
    let text: string;
    if (original && baseline) {
      const check = { syntax: false };
      text = this.patch(original, baseline, next, check);
      // A local splice can change syntax across node boundaries. An edit to
      // ordinary words in an otherwise plain cell needn't reparse a whole table.
      if (check.syntax) {
        const canonical = stringify(next).replace(/\r\n|\r|\n/g, this.eol);
        if (text !== canonical && semantic(parse(text)) !== semantic(parse(canonical))) text = canonical;
      }
    } else text = stringify(next).replace(/\r\n|\r|\n/g, this.eol);
    this.rendered.set(next, text);
    return text;
  }
  private patch(original: Ast, before: Ast, after: Ast, check: { syntax: boolean }, inTable = false, onlyText = false): string {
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
            let insert = edit.text.replace(/([\\`*_\[\]<>])/g, (_, ch) => ch === '_' && raw.includes('_') ? ch : `\\${ch}`).replace(/\r\n|\r|\n/g, this.eol);
            if (inTable) insert = insert.replace(/\|/g, '\\|');
            return raw.slice(0, start) + insert + raw.slice(start + edit.to - edit.from);
          }
        }
      }
      const a = original.children, b = before.children, c = after.children;
      if (a && b && c && a.length === b.length && b.length === c.length && b.every((n, i) => n.type === c[i].type) && a.every(n => n.position)) {
        let result = '', cursor = original.position!.start.offset;
        for (let i = 0; i < a.length; i++) {
          const onlyText = a.length === 1 && ['paragraph', 'heading', 'tableCell'].includes(original.type) && original.type === before.type;
          result += this.text.slice(cursor, a[i].position!.start.offset) + this.patch(a[i], b[i], c[i], check, inTable || before.type === 'table', onlyText);
          cursor = a[i].position!.end.offset;
        }
        return result + this.text.slice(cursor, original.position!.end.offset);
      }
    }
    // Structural changes: serialize this container, then reuse unchanged child source where context permits.
    check.syntax = true;
    const bullet = before.type === 'list' && !before.ordered ? /^\s*([-+*])\s/.exec(this.raw(original))?.[1] as '-'|'+'|'*'|undefined : undefined;
    let canonical = stringify(after, bullet ? {bullet} : undefined).replace(/\r\n|\r|\n/g, this.eol);
    // Reuse unchanged descendants inside a structurally changed container when the
    // serializer retained their nesting/indentation context (e.g. untouched list items).
    const parsed = parse(canonical).children?.[0];
    const replacements: { from: number; to: number; text: string }[] = [];
    const restore = (generated: Ast, actual: Ast) => {
      if (generated.type !== actual.type || !actual.position) return;
      const old = generated._id && this.originals.get(generated._id);
      const baseline = generated._id && this.baselines.get(generated._id);
      if (old && baseline && semantic(baseline) === semantic(generated)) {
        const oldColumn = old.position!.start.offset - this.text.lastIndexOf('\n', old.position!.start.offset - 1);
        const newColumn = actual.position.start.offset - canonical.lastIndexOf('\n', actual.position.start.offset - 1);
        if (oldColumn === newColumn || !this.raw(old).includes('\n')) {
          replacements.push({ from: actual.position.start.offset, to: actual.position.end.offset, text: this.raw(old) }); return;
        }
      }
      if (generated.children?.length === actual.children?.length) generated.children?.forEach((c,i) => restore(c, actual.children![i]));
    };
    if (parsed?.type === after.type && after.children?.length === parsed.children?.length) after.children?.forEach((n,i) => restore(n,parsed.children![i]));
    for (const edit of replacements.sort((a,b)=>b.from-a.from)) canonical = canonical.slice(0,edit.from)+edit.text+canonical.slice(edit.to);
    return canonical;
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
      result += this.render(next[i]);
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
