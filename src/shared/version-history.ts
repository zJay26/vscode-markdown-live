import { rebaseEdits, validatedRanges, type Edit } from './protocol';

interface Entry {
  next: number;
  beforeLength: number;
  edits: Edit[];
  cost: number;
}

/**
 * One entry per VS Code content event. Never rediscover edit locations by
 * diffing two snapshots: with repeated paragraphs that can target the wrong one.
 * The budget bounds UTF-16 payload plus a per-edit bookkeeping allowance.
 */
export class VersionHistory {
  private entries = new Map<number, Entry>();
  private cost = 0;
  constructor(
    public version: number,
    private length: number,
    private readonly byteBudget = 2 * 1024 * 1024,
    private readonly versionBudget = 256
  ) {}

  private reset(version: number, length: number) {
    this.version = version;
    this.length = length;
    this.entries.clear();
    this.cost = 0;
  }

  record(version: number, length: number, changes: Edit[]): Edit[] | undefined {
    if (version === this.version && !changes.length && this.length === length) return;
    // An untracked replacement, EOL conversion or dropped event invalidates
    // earlier coordinates. Never guess even if the resulting length matches.
    if (!changes.length || version !== this.version + 1) {
      this.reset(version, length);
      return;
    }
    let edits: Edit[];
    try { edits = validatedRanges(this.length, changes); }
    catch { this.reset(version, length); return; }
    let projected = this.length;
    let cost = 64;
    for (const e of edits) {
      projected += e.text.length - (e.to - e.from);
      cost += 64 + e.text.length * 2;
    }
    if (projected !== length || cost > this.byteBudget) {
      this.reset(version, length);
      return;
    }
    this.entries.set(this.version, { next: version, beforeLength: this.length, edits, cost });
    this.version = version;
    this.length = length;
    this.cost += cost;
    while (this.entries.size > this.versionBudget || this.cost > this.byteBudget) {
      const [version, first] = this.entries.entries().next().value!;
      this.cost -= first.cost;
      this.entries.delete(version);
    }
    return edits;
  }

  /** Cheap proof that the host applied only the precise requested changes. */
  isExact(from: number, to: number, edits: Edit[]) {
    const entry = this.entries.get(from);
    return !!entry && entry.next === to && entry.edits.length === edits.length && edits.every((e, i) => {
      const actual = entry.edits[i];
      return actual.from === e.from && actual.to === e.to && actual.text === e.text;
    });
  }

  /** Map both ways so a newer webview draft can also consume real host ranges. */
  prepare(base: number, requested: Edit[]) {
    const start = base === this.version ? this.length : this.entries.get(base)?.beforeLength;
    if (start === undefined) return { error: 'expired' } as const;
    let edits = validatedRanges(start, requested);
    const changes: Edit[][] = [];
    for (let v = base; v !== this.version;) {
      const batch = this.entries.get(v);
      if (!batch) return { error: 'expired' } as const;
      const next = rebaseEdits(edits, batch.edits);
      const forward = rebaseEdits(batch.edits, edits);
      if (!next || !forward) return { error: 'overlap' } as const;
      edits = next;
      changes.push(forward);
      v = batch.next;
    }
    return { edits, changes };
  }
}
