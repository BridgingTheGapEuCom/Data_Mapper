// Several files as one. They are stored as they are, without compression, so nothing more is needed for it.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n; });
const crc = (bytes: Uint8Array) => { let c = ~0; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ c >>> 8; return ~c >>> 0; };

export function zip(files: { path: string; bytes: Uint8Array }[]): Uint8Array {
  // Two files with one name, or one outside of the folder, would write over something when the archive is opened.
  const names = new Set<string>();
  for (const { path } of files) {
    if (!path || /^[/\\]|^[a-z]:|\\/i.test(path) || path.split('/').some(s => s === '..' || s === '.' || !s)) throw new Error(`"${path}" is no path for a file in an archive`);
    if (names.has(path.toLowerCase())) throw new Error(`Two of the files would be written as "${path}"`);
    names.add(path.toLowerCase());
  }
  const parts: Uint8Array[] = [], list: Uint8Array[] = [];
  let at = 0;
  /** Numbers of two or four bytes, the lowest one first. */
  const head = (...fields: [size: 2 | 4, value: number][]) => { const out = new DataView(new ArrayBuffer(fields.reduce((n, [s]) => n + s, 0))); let i = 0; for (const [s, v] of fields) { if (s === 2) out.setUint16(i, v, true); else out.setUint32(i, v, true); i += s; } return new Uint8Array(out.buffer); };
  for (const { path, bytes } of files) {
    // Names are UTF-8. The date is always the first one that is possible, so that the same files give the same result.
    const name = new TextEncoder().encode(path), same: [2 | 4, number][] = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc(bytes)], [4, bytes.length], [4, bytes.length], [2, name.length], [2, 0]];
    list.push(head([4, 0x02014B50], [2, 20], ...same, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    const start = head([4, 0x04034B50], ...same);
    parts.push(start, name, bytes);
    at += start.length + name.length + bytes.length;
  }
  const size = list.reduce((n, b) => n + b.length, 0), all = [...parts, ...list, head([4, 0x06054B50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0])], out = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
  let i = 0;
  for (const b of all) { out.set(b, i); i += b.length; }
  return out;
}
