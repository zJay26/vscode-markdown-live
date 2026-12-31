import type { ClientMessage } from './protocol';

const maxImage = 25 * 1024 * 1024;
const validOffset = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const bounded = (v: unknown, limit: number) => typeof v === 'string' && v.length <= limit;
export const validId = (v: unknown): v is string => typeof v === 'string' && !!v.length && v.length <= 128;

/** Only dispatch messages with the expected shape. Edit bounds need a known
 * document version, and image checks return an operation-specific error. */
export function isClientMessage(raw: unknown): raw is ClientMessage {
  if (!raw || typeof raw !== 'object') return false;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case 'ready': case 'save': case 'openChanges': return true;
    case 'setting': return m.name === 'theme' ? m.value === 'auto' || m.value === 'light' || m.value === 'dark' : m.name === 'toolbar' && typeof m.value === 'boolean';
    case 'linkTargets': return validId(m.id) && bounded(m.query, 1024);
    case 'rename': return validId(m.id) && validOffset(m.version) && validOffset(m.offset) && (m.name === undefined || bounded(m.name, 4096));
    case 'source': return validOffset(m.offset);
    case 'undo': case 'redo': return m.id === undefined || validId(m.id);
    case 'copy': return typeof m.text === 'string';
    case 'recover': return validId(m.id) && typeof m.text === 'string';
    case 'openLink': return bounded(m.href, 32768);
    case 'resolveImages': return (m.approved === undefined || typeof m.approved === 'boolean') && Array.isArray(m.paths) && m.paths.length <= 1000 && m.paths.every(path => bounded(path, 32768));
    case 'image': return validId(m.id) && bounded(m.name, 1024) && (m.bytes instanceof ArrayBuffer || Array.isArray(m.bytes));
    case 'edit': return validId(m.id) && validOffset(m.version) && Array.isArray(m.edits)
      && m.edits.length > 0 && m.edits.length <= 100000 && m.edits.every(e =>
        !!e && validOffset(e.from) && validOffset(e.to) && e.to >= e.from && typeof e.text === 'string');
    default: return false;
  }
}

export function imageBytes(bytes: ArrayBuffer | number[]): Uint8Array | undefined {
  if (bytes instanceof ArrayBuffer) return bytes.byteLength && bytes.byteLength <= maxImage ? new Uint8Array(bytes) : undefined;
  if (!Array.isArray(bytes) || !bytes.length || bytes.length > maxImage) return;
  for (const b of bytes) if (!Number.isInteger(b) || b < 0 || b > 255) return;
  return Uint8Array.from(bytes);
}
