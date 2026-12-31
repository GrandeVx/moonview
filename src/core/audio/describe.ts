// Text a model can read instead of ears.
import { fftOf } from './fft.ts'
import { FEATS, FEAT_RATE, STRIDE, type AudioTrack } from './types.ts'

export interface Partial_ { /** signed Hz: + counter-clockwise, - clockwise */ f: number; /** relative amplitude, loudest = 1 */ a: number }
export interface Figure { t: number; partials: Partial_[]; /** Hz of the common fundamental, 0 if inharmonic */ base: number; /** signed multiples of base */ ratios: number[]; /** n-fold rotational symmetry of the XY figure (0: none) */ fold: number }
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : Math.abs(a))
const r2 = (x: number) => Math.round(x * 100) / 100

/** What the scope draws at time t: signed partials, integer ratios and symmetry. */
export function figure(tr: AudioTrack, t: number): Figure {
  const N = 16384, re = new Float64Array(N), im = new Float64Array(N), o = Math.round(t * tr.sr) - N / 2
  for (let i = 0; i < N; i++) { const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / N) + 0.08 * Math.cos((4 * Math.PI * i) / N); re[i] = (tr.L[o + i] ?? 0) * w; im[i] = (tr.R[o + i] ?? 0) * w }
  fftOf(N).run(re, im)
  const m = re.map((x, i) => Math.hypot(x, im[i])), at = (i: number) => m[(i + N) % N], ps: Partial_[] = []
  for (let i = -N / 2 + 1; i < N / 2; i++) { const b = at(i); if (b > N * 1e-4 && b > at(i - 1) && b >= at(i + 1)) { const x = Math.log(at(i - 1) + 1e-12), y = Math.log(b), z = Math.log(at(i + 1) + 1e-12), d = x - 2 * y + z; ps.push({ f: ((i + (d ? (0.5 * (x - z)) / d : 0)) * tr.sr) / N, a: b }) } }
  ps.sort((x, y) => y.a - x.a); const top = ps[0]?.a ?? 1, partials = ps.filter(p => p.a > top * 0.2 && Math.abs(p.f) > 15).slice(0, 8).map(p => ({ f: r2(p.f), a: r2(p.a / top) }))
  let base = 0, ratios: number[] = []
  if (partials.length > 1) { const lo = Math.min(...partials.map(p => Math.abs(p.f))); for (let k = 1; k <= 4 && !base; k++) { const b = lo / k; if (partials.every(p => Math.abs(p.f / b - Math.round(p.f / b)) < 0.04)) { base = r2(b); ratios = partials.map(p => Math.round(p.f / b)) } } }
  return { t: r2(t), partials, base, ratios, fold: ratios.slice(1).reduce((g, x) => gcd(g, x - ratios[0]), 0) }
}
/** XY oscilloscope in braille characters: L → right, R → up. */
export function scope(tr: AudioTrack, t: number, dur = 0.05, cols = 36): string {
  const rows = cols >> 1, W = cols * 2, H = rows * 4, c = new Uint8Array(cols * rows), i0 = Math.max(0, Math.round(t * tr.sr)), i1 = Math.min(tr.L.length, i0 + Math.round(dur * tr.sr)); let m = 1e-6
  for (let i = i0; i < i1; i++) m = Math.max(m, Math.abs(tr.L[i]), Math.abs(tr.R[i]))
  for (let i = i0; i < i1 - 1; i++) for (let k = 0; k < 4; k++) { const x = Math.round((((tr.L[i] + ((tr.L[i + 1] - tr.L[i]) * k) / 4) / m) * 0.5 + 0.5) * (W - 1)), y = Math.round((0.5 - ((tr.R[i] + ((tr.R[i + 1] - tr.R[i]) * k) / 4) / m) * 0.5) * (H - 1)); c[(y >> 2) * cols + (x >> 1)] |= [[1, 8], [2, 16], [4, 32], [64, 128]][y & 3][x & 1] }
  return Array.from({ length: rows }, (_, r) => Array.from(c.subarray(r * cols, (r + 1) * cols), v => String.fromCharCode(0x2800 + v)).join('')).join('\n')
}
/** Compact analysis: `describe(track).text` to read, the other fields to compute with. */
export function describe(tr: AudioTrack, cols = 72) {
  const n = tr.nFeat, f = (k: string, i: number) => tr.feats[i * STRIDE + FEATS.indexOf(k as any)], dur = tr.dur
  const curve = (k: string) => Array.from({ length: cols }, (_, c) => { let m = 0; for (let i = Math.floor((c / cols) * n); i < Math.max(Math.floor((c / cols) * n) + 1, ((c + 1) / cols) * n); i++) m = Math.max(m, f(k, Math.min(i, n - 1))); return '▁▂▃▄▅▆▇█'[Math.min(7, Math.floor(m * 7.99))].replace('▁', m < 0.01 ? ' ' : '▁') }).join('')
  let s = 0, pk = 0, ll = 0, rr = 0, lr = 0; for (let i = 0; i < tr.L.length; i++) { const a = tr.L[i], b = tr.R[i]; ll += a * a; rr += b * b; lr += a * b; pk = Math.max(pk, Math.abs(a), Math.abs(b)) } s = Math.sqrt((ll + rr) / 2 / tr.L.length)
  const silences: [number, number][] = []; for (let i = 0, a = -1; i <= n; i++) { const q = i < n && f('peak', i) < 0.003; if (q && a < 0) a = i; if (!q && a >= 0) { if (i - a > 5) silences.push([r2(a / FEAT_RATE), r2(Math.min(dur, i / FEAT_RATE))]); a = -1 } }
  // band balance over the whole file, dB relative to total
  const N = 4096, F = fftOf(N), e = new Float64Array(6), ed = [20, 60, 150, 500, 2500, 8000, 20000], hop = Math.max(N, Math.floor(tr.L.length / 200)); let tot = 1e-12
  for (let o = 0; o + N <= tr.L.length; o += hop) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); re[i] = tr.L[o + i] * w; im[i] = tr.R[o + i] * w } F.run(re, im); for (let k = 1; k < N; k++) { const h = (Math.min(k, N - k) * tr.sr) / N, b = ed.findIndex((x, i) => h >= x && h < ed[i + 1]); if (b >= 0) { const p = re[k] ** 2 + im[k] ** 2; e[b] += p; tot += p } } }
  const balance = Object.fromEntries(['sub', 'bass', 'lowmid', 'mid', 'presence', 'air'].map((k, i) => [k, Math.round(10 * Math.log10(e[i] / tot + 1e-9))]))
  const sm = Array.from({ length: n }, (_, i) => { let q = 0, c = 0; for (let j = Math.max(0, i - 15); j < Math.min(n, i + 15); j++) { q += f('rms', j); c++ } return q / c }), jump = sm.map((_, i) => (sm[Math.min(n - 1, i + 18)] - sm[Math.max(0, i - 18)])), moments: { t: number; what: string }[] = []
  const pick = (what: string, g: (i: number) => number, th: number, c: number) => { const used: number[] = []; for (const i of [...sm.keys()].sort((a, b) => g(b) - g(a))) { if (used.length >= c || g(i) < th) break; if (used.every(j => Math.abs(j - i) > FEAT_RATE)) { used.push(i); moments.push({ t: r2(i / FEAT_RATE), what }) } } }
  pick('loudest', i => sm[i], 0.1, 1); pick('rise', i => jump[i], 0.25, 4); pick('drop', i => -jump[i], 0.25, 4); for (const [a, b] of silences) moments.push({ t: a, what: `silence until ${b}` }); moments.sort((a, b) => a.t - b.t)
  const events: Record<string, { count: number; times: number[] }> = {}; for (const v of tr.events) { const g = (events[v.name] ??= { count: 0, times: [] }); g.count++; if (g.times.length < 24) g.times.push(r2(v.t)) }
  const figures = tr.silent ? [] : Array.from({ length: 8 }, (_, i) => figure(tr, ((i + 0.5) / 8) * dur)).filter(x => x.partials.length)
  const db = (x: number) => (x > 1e-6 ? (20 * Math.log10(x)).toFixed(1) : '-inf'), corr = r2(lr / Math.sqrt(ll * rr + 1e-12))
  const text = tr.silent ? `silent, ${dur}s` : [
    `${r2(dur)}s · peak ${db(pk)} dB · rms ${db(s)} dB · L/R correlation ${corr} · ${tr.bpm ? `${tr.bpm.toFixed(1)} bpm` : 'no clear pulse'}`,
    ...['rms', 'low', 'mid', 'high', 'onset'].map(k => `${k.padEnd(6)}|${curve(k)}|`), `${' '.repeat(7)}0s${' '.repeat(Math.max(1, cols - 2 - `${r2(dur)}s`.length))}${r2(dur)}s`,
    `balance dB: ${Object.entries(balance).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
    `moments: ${moments.map(m => `${m.t} ${m.what}`).join(' · ') || 'even throughout'}`,
    `figures: ${figures.map(g => `${g.t}s ${g.ratios.length ? `[${g.ratios.join(',')}]×${g.base}Hz${g.fold > 1 ? ` ${g.fold}-fold` : ''}` : g.partials.length > 4 ? 'dense/noisy' : g.partials.map(p => `${p.f > 0 ? '+' : ''}${Math.round(p.f)}Hz`).join(' ')}`).join(' · ')}`,
    `events: ${Object.entries(events).map(([k, v]) => `${k}×${v.count} @ ${v.times.slice(0, 10).join(' ')}${v.count > 10 ? ' …' : ''}`).join('\n        ') || 'none'}`,
  ].join('\n')
  return { text, dur, bpm: tr.bpm, peak: r2(pk), rms: Math.round(s * 1e4) / 1e4, correlation: corr, balance, silences, moments, figures, events }
}
