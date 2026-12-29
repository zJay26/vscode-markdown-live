/**
 * npm run benchmark
 *
 * Compare two paths in this build after a ProseMirror transaction is applied:
 * serialize Markdown, compute the outgoing patch, and update document metrics.
 * No DOM, VS Code messaging, disk I/O, or initial parsing is timed. Results are
 * descriptive only: a shared CI machine is not a stable latency threshold.
 */
import assert from 'node:assert/strict';
import { EditorState } from '@milkdown/kit/prose/state';
import { SourceDocument } from '../src/core/markdown';
import { fromSource, toAst } from '../src/core/schema';
import { trackEdit, snapshotFor, snapshotEdits } from '../src/core/snapshot';
import { applyEdits, minimalEdit } from '../src/shared/protocol';
import { VersionHistory } from '../src/shared/version-history';
import { documentInfo } from '../src/core/document-info';

const warmups = 10, samples = 100;
function timings(ms: number[]) {
  ms.sort((a, b) => a - b);
  const percentile = (p: number) => +ms[Math.ceil(samples * p) - 1].toFixed(3);
  return { medianMs: percentile(0.5), p95Ms: percentile(0.95) };
}

function run(blocks: number, mode: 'full' | 'incremental') {
  const text = Array.from({ length: blocks }, (_, i) => 'foo bar ' + i + ' 数据').join('\n\n') + '\n';
  const source = new SourceDocument(text), doc = fromSource(source);
  let state = EditorState.create({ doc });
  let latest = snapshotFor(source, doc).text;
  const middle = Math.floor(blocks / 2);
  const pos = doc.resolve(0).posAtIndex(middle) + 3;
  const offset = snapshotFor(source, doc).range(middle).from + 2;
  documentInfo(doc);
  const ms: number[] = [];
  for (let i = -warmups; i < samples; i++) {
    const tr = state.tr.insertText('x', pos);
    state = state.apply(tr);
    const start = performance.now();
    const before = latest;
    let edits;
    if (mode === 'incremental') {
      trackEdit(source, tr, state.doc);
      edits = snapshotEdits(source, state.doc, before);
      latest = snapshotFor(source, state.doc).text;
    } else {
      latest = source.serialize(toAst(state.doc), []);
      edits = minimalEdit(before, latest);
    }
    documentInfo(state.doc);
    const elapsed = performance.now() - start;
    if (i >= 0) ms.push(elapsed);
    assert.equal(edits.length, 1);
    assert.equal(edits[0].text, 'x');
    assert.equal(edits[0].from, edits[0].to);
    // A whole-string diff can place an insertion anywhere within a run of x.
    assert.ok(edits[0].from >= offset && edits[0].from <= offset + i + warmups);
  }
  assert.equal(latest, text.slice(0, offset) + 'x'.repeat(warmups + samples) + text.slice(offset));
  assert.equal(latest, source.serialize(toAst(state.doc)));
  return { blocks, bytes: Buffer.byteLength(text), mode, ...timings(ms) };
}

// Time the host's bidirectional range transformation. Each local edit and
// remote edit changes length, shifting every later edit in the opposite batch.
function merge(count: number) {
  const text = 'a b\n'.repeat(count);
  const local = Array.from({ length: count }, (_, i) => ({ from: i * 4, to: i * 4 + 1, text: 'AA' }));
  const remote = Array.from({ length: count }, (_, i) => ({ from: i * 4 + 2, to: i * 4 + 3, text: 'BBB' }));
  const history = new VersionHistory(1, text.length);
  const afterRemote = applyEdits(text, remote);
  assert.ok(history.record(2, afterRemote.length, remote));
  const ms: number[] = [];
  for (let i = -warmups; i < samples; i++) {
    const start = performance.now();
    const result = history.prepare(1, local);
    const elapsed = performance.now() - start;
    if (i >= 0) ms.push(elapsed);
    assert.ok(result.edits && result.changes);
    assert.equal(result.edits.length, count);
    assert.equal(result.changes[0].length, count);
    if (i === samples - 1) {
      const expected = 'AA BBB\n'.repeat(count);
      assert.equal(applyEdits(afterRemote, result.edits), expected);
      assert.equal(applyEdits(applyEdits(text, local), result.changes[0]), expected);
    }
  }
  return { mode: 'host-merge', localEdits: count, remoteEdits: count, ...timings(ms) };
}

console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, warmups, samples }));
for (const blocks of [1000, 5000, 25000]) {
  for (const mode of ['full', 'incremental'] as const) console.log(JSON.stringify(run(blocks, mode)));
}
console.log(JSON.stringify(merge(10_000)));
