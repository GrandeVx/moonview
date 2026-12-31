/** In-place radix-2 complex FFT with cached tables. `new Fft(4096).run(re, im)`; bins 1..N/2-1 turn counter-clockwise (L→x, R→y), bins N/2+1..N-1 clockwise. */
export class Fft {
  readonly n: number
  private rev: Uint32Array; private c: Float64Array; private s: Float64Array
  constructor(n: number) {
    if (n < 2 || n & (n - 1)) throw new Error(`Fft size must be a power of two, got ${n}`)
    this.n = n; this.rev = new Uint32Array(n); this.c = new Float64Array(n / 2); this.s = new Float64Array(n / 2)
    for (let i = 1; i < n; i++) this.rev[i] = (this.rev[i >> 1] >> 1) | (i & 1 ? n >> 1 : 0)
    for (let i = 0; i < n / 2; i++) { this.c[i] = Math.cos((2 * Math.PI * i) / n); this.s[i] = Math.sin((2 * Math.PI * i) / n) }
  }
  /** forward transform (e^-iωt), unnormalised */
  run(re: Float64Array, im: Float64Array) {
    const { n, rev, c, s } = this
    for (let i = 1; i < n; i++) { const j = rev[i]; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
    for (let i = 0; i < n; i += 2) { const a = re[i + 1], b = im[i + 1]; re[i + 1] = re[i] - a; im[i + 1] = im[i] - b; re[i] += a; im[i] += b }
    for (let h = 2, st = n >> 2; h < n; h <<= 1, st >>= 1)
      for (let i = 0; i < n; i += h << 1)
        for (let k = 0, q = 0; k < h; k++, q += st) {
          const a = i + k, b = a + h, wc = c[q], ws = s[q], x = re[b] * wc + im[b] * ws, y = im[b] * wc - re[b] * ws
          re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y
        }
  }
  /** inverse, normalised by 1/n */
  inverse(re: Float64Array, im: Float64Array) { this.run(im, re); const k = 1 / this.n; for (let i = 0; i < this.n; i++) { re[i] *= k; im[i] *= k } }
}
const cache = new Map<number, Fft>()
export const fftOf = (n: number) => cache.get(n) ?? (cache.set(n, new Fft(n)), cache.get(n)!)

/** Real FFT of 2^k samples through one complex transform of half the size. Returns bins 0..n/2 inclusive. */
export function rfft(x: ArrayLike<number>): { re: Float64Array; im: Float64Array } {
  const n = x.length, h = n / 2, a = new Float64Array(h), b = new Float64Array(h), re = new Float64Array(h + 1), im = new Float64Array(h + 1)
  for (let i = 0; i < h; i++) { a[i] = x[2 * i]; b[i] = x[2 * i + 1] }
  fftOf(h).run(a, b)
  for (let k = 0; k <= h; k++) {
    const i = k % h, j = (h - k) % h, er = (a[i] + a[j]) / 2, ei = (b[i] - b[j]) / 2, or = (b[i] + b[j]) / 2, oi = (a[j] - a[i]) / 2, w = (-2 * Math.PI * k) / n, c = Math.cos(w), s = Math.sin(w)
    re[k] = er + or * c - oi * s; im[k] = ei + or * s + oi * c
  }
  return { re, im }
}
