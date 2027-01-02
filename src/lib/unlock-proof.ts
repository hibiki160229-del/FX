/** Proof of work asked of new browsers while many unlock attempts are failing. */
export type UnlockChallenge = { challenge: string; bits: number };
export type UnlockProof = { challenge: string; nonce: string };

export function hasLeadingZeroBits(hash: Uint8Array, bits: number): boolean {
  for (let i = 0; i < bits; i++) {
    if (hash[i >> 3] & (0x80 >> (i & 7))) return false;
  }
  return true;
}

const K = new Uint32Array(64);
const H0 = new Uint32Array(8);
for (let n = 2, i = 0; i < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
  if (!prime) continue;
  const frac = (x: number) => ((x - Math.floor(x)) * 2 ** 32) >>> 0;
  if (i < 8) H0[i] = frac(Math.sqrt(n));
  K[i++] = frac(Math.cbrt(n));
}

/** Synchronous SHA-256 for short ASCII input. */
export function sha256Ascii(text: string): Uint8Array {
  const len = text.length;
  const buf = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  for (let i = 0; i < len; i++) buf[i] = text.charCodeAt(i);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(buf.length - 4, len * 8);
  const h = Uint32Array.from(H0);
  const w = new Uint32Array(64);
  const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < buf.length; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      w[i] = w[i - 16] + (r(x, 7) ^ r(x, 18) ^ (x >>> 3)) + w[i - 7] + (r(y, 17) ^ r(y, 19) ^ (y >>> 10));
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => (h[i] += v));
  }
  const out = new DataView(new ArrayBuffer(32));
  h.forEach((v, i) => out.setUint32(i * 4, v));
  return new Uint8Array(out.buffer);
}

export async function solveUnlockChallenge({ challenge, bits }: UnlockChallenge): Promise<UnlockProof> {
  for (let n = 0; ; n++) {
    const nonce = String(n);
    if (hasLeadingZeroBits(sha256Ascii(`${challenge}:${nonce}`), bits)) return { challenge, nonce };
    if (n % 5000 === 4999) await new Promise((res) => setTimeout(res, 0));
  }
}
