// Analysis: what the picture can know about the sound. 60 Hz, windows centred on the frame time.
import { fftOf } from './fft.ts'
import { FEATS, FEAT_RATE as FR, BANDS, STRIDE, type AudioEvent } from './types.ts'

const F = Object.fromEntries(FEATS.map((k, i) => [k, i])) as Record<(typeof FEATS)[number], number>
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
/** reference level: high percentile of the non-silent frames, never far below the maximum */
function loud(x: Float32Array, q = 0.95, floor = 1e-3) {
  let m = 0; for (const v of x) if (v > m) m = v
  if (m <= floor) return 0
  const s = x.filter(v => v > m * 0.02).sort(); return Math.max(s[Math.floor((s.length - 1) * q)], m * 0.55)
}
/** forward+backward one-pole: smooth without delay */
function smooth0(x: Float32Array, tau: number) {
  const k = 1 - Math.exp(-1 / (tau * FR)), y = Float32Array.from(x)
  for (let i = 1; i < y.length; i++) y[i] = y[i - 1] + (y[i] - y[i - 1]) * k
  for (let i = y.length - 2; i >= 0; i--) y[i] = y[i + 1] + (y[i] - y[i + 1]) * k
  return y
}
/** novelty minus its local mean, in units of its own strong peaks */
function adaptive(x: Float32Array, floor: number) {
  const n = x.length, out = new Float32Array(n), W = 12
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) { s += x[j]; c++ } out[i] = Math.max(0, x[i] - (1.3 * s) / c - floor) }
  const r = loud(out, 0.98, 1e-4); if (r) for (let i = 0; i < n; i++) out[i] = clamp(out[i] / r)
  return out
}
function peaks(x: Float32Array, th: number, gap: number) {
  const r: number[] = []
  for (let i = 0; i < x.length; i++) {
    if (x[i] < th || x[i] < (x[i - 1] ?? 0) || x[i] <= (x[i + 1] ?? 0)) continue
    const l = r[r.length - 1]; if (l !== undefined && i - l < gap) { if (x[i] > x[l]) r[r.length - 1] = i } else r.push(i)
  }
  return r
}
/** tempo (autocorrelation with a mild prior around 110 bpm) then dynamic-programming beat tracking */
function track(o: Float32Array): { bpm: number; beats: number[]; conf: number } | null {
  const n = o.length; if (n < FR * 3) return null
  let m = 0; for (const v of o) m += v; m /= n; if (m < 1e-4) return null
  const s = new Float32Array(n); for (let i = 0; i < n; i++) s[i] = ((o[i - 1] ?? 0) + 2 * o[i] + (o[i + 1] ?? 0)) / 4 - m
  let e = 0; for (const v of s) e += v * v; e /= n
  const ac = (l: number) => { let q = 0; for (let i = l; i < n; i++) q += s[i] * s[i - l]; return q / (n - l) / e }
  const top = Math.min(n - 2, 150), A = new Float32Array(top + 1); for (let l = 10; l <= top; l++) A[l] = ac(l)
  let P = 0, best = 0
  for (let l = 18; l <= Math.min(top - 1, 72); l++) { const w = Math.exp(-0.5 * (Math.log2((60 * FR) / l / 110) / 0.75) ** 2), v = (A[l] + 0.5 * (2 * l <= top ? Math.max(A[2 * l], A[2 * l + 1] ?? 0, A[2 * l - 1]) : A[l]) + 0.25 * Math.max(0, A[l >> 1])) * w; if (A[l] >= A[l - 1] && A[l] >= A[l + 1] && v > best) { best = v; P = l } }
  const conf = P ? A[P] : 0
  if (!P || conf < 0.2) return null
  const d = A[P - 1] - 2 * A[P] + A[P + 1]; let per = P + (d ? clamp((0.5 * (A[P - 1] - A[P + 1])) / d, -0.5, 0.5) : 0)
  const sc = new Float32Array(n), prev = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) { let b = 0, bi = -1; for (let j = Math.max(0, Math.round(i - 2 * per)); j <= i - per / 2; j++) { const v = sc[j] - 8 * Math.log((i - j) / per) ** 2; if (v > b) { b = v; bi = j } } sc[i] = o[i] + b; prev[i] = bi }
  let i = n - 1; for (let j = Math.max(0, Math.round(n - per)); j < n; j++) if (sc[j] > sc[i]) i = j
  const b: number[] = []; for (; i >= 0; i = prev[i]) b.push(i); b.reverse(); if (b.length < 3) return null
  while (b[0] - per > -1) b.unshift(Math.max(0, b[0] - per))
  while (b[b.length - 1] + per < n) b.push(b[b.length - 1] + per)
  // least squares tempo, lightly regularised beat times
  const k = b.length, mx = (k - 1) / 2, my = b.reduce((x, y) => x + y, 0) / k; let u = 0, v = 0; b.forEach((y, x) => { u += (x - mx) * (y - my); v += (x - mx) ** 2 })
  per = u / v; const steady = b.every((y, x) => Math.abs(y - (my + (x - mx) * per)) < 3.5)
  return { bpm: (60 * FR) / per, conf, beats: b.map((y, x) => Math.max(0, (steady ? my + (x - mx) * per : y) / FR)) }
}
/** start of an attack near t, to ~2 ms: the steepest rise between the 10 ms before and the 10 ms after, then the first 2 ms block that carries it. Works on the derivative, so small bright attacks show through heavy lows. */
function refine(L: Float32Array, R: Float32Array, sr: number, t: number) {
  const h = Math.round(sr * 0.002), c = Math.round(t * sr), e: number[] = [], N = 20
  for (let k = -N; k <= N; k++) { let s = 0; for (let i = Math.max(0, c + k * h); i < Math.min(L.length, c + (k + 1) * h); i++) { const a = L[i] - (L[i - 1] ?? 0), b = R[i] - (R[i - 1] ?? 0); s += a * a + b * b } e.push(Math.sqrt(s / h)) }
  const mean = (a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += e[i]; return s / (b - a) }
  let b = -1, bi = N
  for (let i = 5; i < e.length - 5; i++) { const d = (mean(i, i + 5) - mean(i - 5, i)) * (1 - (0.4 * Math.abs(i - N)) / N); if (d > b) { b = d; bi = i } }
  const base = mean(bi - 5, bi - 2), top = Math.max(...e.slice(bi - 2, bi + 5)); let i = bi - 2; while (i < bi + 4 && e[i] < base + 0.25 * (top - base)) i++
  return Math.max(0, (c + (i - N) * h) / sr)
}

export interface Analysis { feats: Float32Array; nFeat: number; bpm?: number; events: AudioEvent[] }
/**
 * Fill the feature table. `o.bpm`: trust this tempo (beats from t=0) instead of tracking.
 * `o.detect`: also return 'onset' 'kick' 'hat' 'beat' events {t, amp}.
 */
export function analyse(L: Float32Array, R: Float32Array, sr: number, dur: number, o: { bpm?: number; detect?: boolean } = {}): Analysis {
  const n = Math.max(1, Math.floor(dur * FR + 1e-6) + 1), feats = new Float32Array(n * STRIDE), col = () => new Float32Array(n)
  const NL = 4096, NS = 1024, big = fftOf(NL), sml = fftOf(NS), wl = hann(NL), ws = hann(NS), re = new Float64Array(NL), im = new Float64Array(NL), sr_ = new Float64Array(NS), si = new Float64Array(NS)
  const pl = new Float64Array(NL / 2 + 1), ps = new Float64Array(NS / 2 + 1), hl = sr / NL, hs = sr / NS
  const rms = col(), low = col(), mid = col(), high = col(), cen = col(), wid = col(), pan = col(), pk = col(), pit = col(), nv = col(), nk = col(), nh = col()
  const edges = Float64Array.from({ length: BANDS + 1 }, (_, i) => 30 * (16000 / 30) ** (i / BANDS)), bands = new Float32Array(n * BANDS)
  // novelty bands: 40 log bands over the short spectrum
  const G = 40, ge = Array.from({ length: G + 1 }, (_, i) => Math.max(1, Math.round((40 * 400 ** (i / G)) / hs))), sg = new Float32Array(n * G)
  // autocorrelation of the window, to undo its taper in pitch detection
  const wr = new Float64Array(NL), wi = new Float64Array(NL); wr.set(wl); big.run(wr, wi); for (let k = 0; k < NL; k++) { wr[k] = wr[k] ** 2 + wi[k] ** 2; wi[k] = 0 } big.run(wr, wi)
  let lastP = 0
  for (let f = 0; f < n; f++) {
    const c = Math.round((f / FR) * sr); let e = 0
    for (let i = 0, j = c - NL / 2; i < NL; i++, j++) { const a = L[j] ?? 0, b = R[j] ?? 0; re[i] = a * wl[i]; im[i] = b * wl[i]; e += a * a + b * b }
    let ll = 0, rr = 0, lr = 0, m = 0, es = 0; const hw = Math.round(sr / FR / 2)
    for (let i = 0, j = c - NS / 2; i < NS; i++, j++) { const a = (L[j] ?? 0) * ws[i], b = (R[j] ?? 0) * ws[i]; sr_[i] = a; si[i] = b; ll += a * a; rr += b * b; lr += a * b }
    for (let j = c - hw; j < c + hw; j++) { const a = L[j] ?? 0, b = R[j] ?? 0; m = Math.max(m, a * a + b * b) }
    pk[f] = Math.min(1, Math.sqrt(m))
    if (e < 1e-9) { continue }
    es = ll + rr; rms[f] = Math.sqrt(es / 2 / (NS * 0.375))
    if (es > 1e-7) { wid[f] = clamp((2 * (es / 2 - lr)) / es); const a = Math.sqrt(ll), b = Math.sqrt(rr); pan[f] = (b - a) / (a + b) }
    big.run(re, im); sml.run(sr_, si)
    const kl = 1 / (NL * NL * 0.375), ks = 1 / (NS * NS * 0.375)
    for (let k = 0; k <= NL / 2; k++) { const q = (NL - k) % NL; pl[k] = (re[k] ** 2 + im[k] ** 2 + (q !== k ? re[q] ** 2 + im[q] ** 2 : 0)) * kl }
    for (let k = 0; k <= NS / 2; k++) { const q = (NS - k) % NS; ps[k] = (sr_[k] ** 2 + si[k] ** 2 + (q !== k ? sr_[q] ** 2 + si[q] ** 2 : 0)) * ks }
    let el = 0, em = 0, eh = 0, wsu = 0, wt = 0
    for (let k = 1; k * hl < 150; k++) el += pl[k]
    for (let k = Math.ceil(150 / hl); k * hl < 2500; k++) em += pl[k]
    for (let k = Math.ceil(2500 / hs); k < NS / 2; k++) eh += ps[k]
    low[f] = Math.sqrt(el); mid[f] = Math.sqrt(em); high[f] = Math.sqrt(eh)
    for (let b = 0; b < BANDS; b++) {
      const a = edges[b], z = edges[b + 1], lo = z < 700, P = lo ? pl : ps, h = lo ? hl : hs
      let v = 0
      if (z - a < h * 1.5) { const x = Math.sqrt(a * z) / h, i = Math.floor(x); v = P[i] + (P[i + 1] - P[i]) * (x - i) }
      else { const i0 = Math.ceil(a / h), i1 = Math.ceil(z / h); for (let i = i0; i < i1; i++) v += P[i]; v *= (z - a) / h / Math.max(1, i1 - i0) }
      bands[f * BANDS + b] = v; const q = Math.sqrt(v); wsu += q; wt += q * b
    }
    cen[f] = wsu > 1e-5 ? wt / wsu / (BANDS - 1) : 0
    for (let g = 0; g < G; g++) { let v = 0; const a = ge[g], z = Math.max(a + 1, ge[g + 1]); for (let i = a; i < z; i++) v += ps[i]; sg[f * G + g] = Math.sqrt(v) }
    // pitch: autocorrelation of z (its real part), first strong peak
    if (e > 1e-4) {
      for (let k = 0; k < NL; k++) { const h = Math.abs(k <= NL / 2 ? k : NL - k) * hl; re[k] = h < 4000 && h > 20 ? re[k] ** 2 + im[k] ** 2 : 0; im[k] = 0 }
      big.run(re, im); const r0 = re[0] / wr[0], a = (l: number) => re[l] / wr[l] / r0, l0 = Math.floor(sr / 2000), l1 = Math.min(NL * 0.45, Math.ceil(sr / 30)) | 0
      let mx = 0, i = l0; while (i < l1 && a(i) > 0.5 * a(i - 1) && a(i) <= a(i - 1)) i++ // leave the zero-lag lobe
      const s0 = i; for (; i < l1; i++) mx = Math.max(mx, a(i))
      if (mx > 0.6) for (i = s0 + 1; i < l1 - 1; i++) { const y = a(i); if (y > 0.9 * mx && y >= a(i - 1) && y >= a(i + 1)) { const p = a(i - 1), q = a(i + 1), d = p - 2 * y + q; lastP = sr / (i + (d ? (0.5 * (p - q)) / d : 0)); break } }
    }
    pit[f] = lastP ? clamp(Math.log2(lastP / 30) / Math.log2(2000 / 30)) : 0
  }
  const lv = loud(rms) || 1
  for (let f = 1; f < n; f++) for (let g = 0; g < G; g++) { const u = (x: number) => Math.log1p((60 * x) / lv), d = Math.max(0, u(sg[f * G + g]) - u(sg[(f - 1) * G + g])); nv[f] += d / G; const fr = ge[g] * hs; if (fr < 130) nk[f] += Math.max(0, sg[f * G + g] - sg[(f - 1) * G + g]) / lv; else if (fr > 5000) nh[f] += d }
  if (rms[0] > 0.05 * lv) { nv[0] = rms[0] / lv; nk[0] = low[0] / lv } // sound that starts at t = 0 is an attack
  const fl = adaptive(nv, 0.03), on = new Float32Array(n); for (let f = 0, e = 0; f < n; f++) on[f] = e = Math.max(fl[f], e * Math.exp(-1 / (0.18 * FR)))
  const tr = o.bpm ? { bpm: o.bpm, conf: 1, beats: Array.from({ length: Math.ceil((dur * o.bpm) / 60) + 1 }, (_, i) => (i * 60) / o.bpm!) } : track(fl)
  const N = (x: Float32Array, q?: number) => { const r = loud(x, q); return r ? x.map(v => clamp(v / r)) : x.fill(0) }
  const nr = N(rms), nl = N(low), nm = N(mid), nH = N(high), x0 = smooth0(nl, 0.5), x1 = smooth0(nm, 0.5), x2 = smooth0(nH, 0.5), cs = smooth0(cen, 0.03)
  let top = 1e-9; const tilt = Float64Array.from({ length: BANDS }, (_, b) => (edges[b] / 200) ** 0.4); for (let i = 0; i < bands.length; i++) { bands[i] *= tilt[i % BANDS]; if (bands[i] > top) top = bands[i] }
  for (let f = 0, b = 0; f < n; f++) {
    const t = f / FR; let beat = 0, phase = 0
    if (tr && lv) { const B = tr.beats; while (b + 1 < B.length && B[b + 1] <= t + 1e-6) b++; if (t >= B[b] - 1e-6) { beat = Math.exp(-(t - B[b]) / 0.14); phase = clamp((t - B[b]) / ((B[b + 1] ?? B[b] + 60 / tr.bpm) - B[b]), 0, 0.9999) } }
    const q = f * STRIDE, v: Record<string, number> = { rms: nr[f], low: nl[f], mid: nm[f], high: nH[f], onset: on[f], centroid: rms[f] > 1e-5 ? cs[f] : 0, width: wid[f], pan: pan[f], peak: pk[f], flux: fl[f], pitch: rms[f] > 1e-4 ? pit[f] : 0, beat, phase, x0: x0[f], x1: x1[f], x2: x2[f] }
    for (const k in v) feats[q + F[k as keyof typeof F]] = v[k]
    for (let k = 0; k < BANDS; k++) { const p = bands[f * BANDS + k]; feats[q + FEATS.length + k] = p > 1e-11 ? clamp(1 + (10 * Math.log10(p / top)) / 60) : 0 }
  }
  const events: AudioEvent[] = []
  if (o.detect) {
    const add = (name: string, x: Float32Array, th: number, gap: number) => { for (const i of peaks(x, th, gap)) events.push({ name, t: refine(L, R, sr, i / FR), amp: +x[i].toFixed(3) }) }
    add('onset', fl, 0.18, 4); const ons = events.slice(); add('kick', adaptive(nk, 0.05), 0.4, 8)
    // the lows of a falling kick arrive after its attack: move it onto the onset it belongs to
    for (const e of events) if (e.name === 'kick') { const o = ons.filter(o => o.t > e.t - 0.09 && o.t < e.t + 0.02).sort((a, b) => b.amp - a.amp)[0]; if (o) e.t = o.t }
    add('hat', adaptive(nh, 0.3), 0.25, 4)
    if (tr) for (const t of tr.beats) if (t < dur) events.push({ name: 'beat', t, amp: 1 })
    events.sort((a, b) => a.t - b.t)
  }
  return { feats, nFeat: n, bpm: tr?.bpm, events }
}
const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n))
