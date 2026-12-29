import { applyEdits, minimalEdit, rebaseThrough, type Edit } from '../shared/protocol';

type Operation = { type: 'save' | 'undo' | 'redo'; text: string };
/** A history request marks a boundary in the input stream even when the
 * preceding WorkspaceEdit has not yet been acknowledged. */
export class Operations {
  private items: Operation[] = [];
  history?: {id: string; text: string};
  private imageWait = new Set<string>();
  private waiting: Operation['type'][] = [];
  private importFailed = false;

  get first() { return this.items[0] as Operation | undefined; }
  get importing() { return this.imageWait.size > 0; }
  get waitingForImage() { return !!this.waiting.length; }
  imageStarted(id: string) { this.imageWait.add(id); }
  imageFinished(id: string, failed: boolean, text: string) {
    if (!this.imageWait.delete(id)) return false;
    this.importFailed ||= failed;
    if (this.importing) return false;
    const interrupted = this.importFailed && this.waiting.includes('save');
    this.importFailed = false;
    for (const type of this.waiting.splice(0)) {
      if (!interrupted || type !== 'save') this.items.push({type, text});
    }
    return interrupted;
  }
  push(type: Operation['type'], text: string) {
    if (this.importing) this.waiting.push(type);
    else this.items.push({type, text});
  }
  shift() { return this.items.shift(); }
  clear() { this.items.length = this.waiting.length = 0; this.history = undefined; }
  // Never use an old checkpoint after the host has merged external edits.
  map(old: string, current: string, changes?: Edit[][]) {
    for (const entry of this.items) {
      if (entry.text === old) { entry.text = current; continue; }
      if (!changes) return false;
      const mapped = rebaseThrough(minimalEdit(old, entry.text), changes);
      if (!mapped) return false;
      entry.text = applyEdits(current, mapped);
    }
    return true;
  }
}

export function mapOffset(offset: number, changes: Edit[][]) {
  for (const batch of changes) {
    for (const change of [...batch].sort((a,b)=>b.from-a.from)) {
      if (offset < change.from) continue;
      offset = offset >= change.to ? offset + change.text.length - (change.to-change.from)
        : change.from + Math.min(change.text.length, offset - change.from);
    }
  }
  return offset;
}
