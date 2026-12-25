// Text out of bytes. The bytes of an original are kept as they are; only what is read from them is text.

/** The encoding that a file says it has: by its first bytes, or in the first line of an XML file. */
export function encodingOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) return 'utf-16le';
  if (bytes[0] === 0xFE && bytes[1] === 0xFF) return 'utf-16be';
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return 'utf-8';
  return /^\s*<\?xml[^>]*?encoding\s*=\s*["']([\w.:-]+)["']/.exec(String.fromCharCode(...bytes.subarray(0, 200)))?.[1].toLowerCase() ?? 'utf-8';
}

/** Fails if the bytes are not in that encoding, or if it is not known. */
export const decode = (bytes: Uint8Array) => new TextDecoder(encodingOf(bytes), { fatal: true }).decode(bytes);
/** The same, only to be shown: what cannot be read is marked instead. */
export function readable(bytes: Uint8Array): string {
  try { return decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
export const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
