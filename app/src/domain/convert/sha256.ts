// SHA-256, to notice when an original was changed. The one of the browser is not there on every page, and always waits.

/** The first bits of the roots of the first primes, as the standard defines them. */
const bits = (x: number) => (x - Math.floor(x)) * 2 ** 32 | 0, primes: number[] = [];
for (let n = 2; primes.length < 64; n++) if (primes.every(p => n % p)) primes.push(n);
const K = Int32Array.from(primes, p => bits(Math.cbrt(p))), START = primes.slice(0, 8).map(p => bits(Math.sqrt(p)));

export function sha256(bytes: Uint8Array): string {
  // The end of the text: one bit, zeros, and the length.
  const rest = bytes.length % 64, full = bytes.length - rest, tail = new Uint8Array(rest < 56 ? 64 : 128), h = Int32Array.from(START), w = new Int32Array(64);
  tail.set(bytes.subarray(full)); tail[rest] = 0x80;
  const size = new DataView(tail.buffer);
  size.setUint32(tail.length - 8, Math.floor(bytes.length / 2 ** 29)); size.setUint32(tail.length - 4, bytes.length * 8 >>> 0);
  const block = (from: Uint8Array, at: number) => {
    for (let i = 0; i < 16; i++) { const j = at + i * 4; w[i] = from[j] << 24 | from[j + 1] << 16 | from[j + 2] << 8 | from[j + 3]; }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      w[i] = w[i - 16] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ x >>> 3) + w[i - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ y >>> 10);
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], z = h[7];
    for (let i = 0; i < 64; i++) {
      const s = z + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + w[i] | 0, t = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c) | 0;
      z = g; g = f; f = e; e = d + s | 0; d = c; c = b; b = a; a = s + t | 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += z;
  };
  for (let i = 0; i < full; i += 64) block(bytes, i);
  for (let i = 0; i < tail.length; i += 64) block(tail, i);
  return [...h].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
