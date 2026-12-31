// Sound in: a score function (synthesised), a file (decoded and analysed), or both. Sound out: samples, features, events.
import { FEATS, STRIDE, type AudioTrack } from './types.ts'
import { ScoreImpl, finish, type Score } from './score.ts'
import { analyse } from './analyse.ts'
export * from './types.ts'
export { describe, figure, scope } from './describe.ts'
export { Fft, rfft } from './fft.ts'

/** `audio: a => {…}` · `audio: { file, gain?, from? }` · `audio: { file, add: a => {…} }` (score over music; its events are readable with a.on('kick', …)) */
export type AudioSpec = ((a: Score) => void) | { file: string; /** linear, default 1 */ gain?: number; /** start offset in the file, seconds */ from?: number; add?: (a: Score) => void }

export const silence = (dur: number): AudioTrack => ({ sr: 48000, L: new Float32Array(2), R: new Float32Array(2), dur, events: [], feats: new Float32Array(STRIDE), nFeat: 1, silent: true })
export const featIndex = (name: string) => FEATS.indexOf(name as any)

/** Deterministic: same spec, same samples. */
export async function buildAudio(spec: AudioSpec | undefined | null, dur: number, host?: { decodeAudio(file: string): Promise<{ sr: number; L: Float32Array; R: Float32Array }> }): Promise<AudioTrack> {
  if (!spec) return silence(dur)
  if (typeof spec === 'function') {
    const a = new ScoreImpl(dur); run(spec, a)
    const { L, R, events } = a.render(), an = analyse(L, R, a.sr, dur, { bpm: a.tempoSet ? a.bpm : undefined })
    if (a.tempoSet && !events.some(e => e.name === 'beat')) for (let i = 0; a.beat(i) < dur - 1e-6; i++) events.push({ name: 'beat', t: a.beat(i), i })
    return { sr: a.sr, L, R, dur, events: events.sort((x, y) => x.t - y.t), feats: an.feats, nFeat: an.nFeat, bpm: an.bpm }
  }
  if (typeof spec !== 'object' || !spec.file) throw new Error('audio must be a function a => {…} or { file, gain?, from?, add? }')
  if (!host) throw new Error('audio files need a host with decodeAudio')
  const src = resample(await host.decodeAudio(spec.file)), sr = src.sr, n = Math.max(2, Math.round(dur * sr)), o = Math.round((spec.from ?? 0) * sr), g = spec.gain ?? 1, L = new Float32Array(n), R = new Float32Array(n)
  if (o >= src.L.length) throw new Error(`audio: from=${spec.from}s is past the end of ${spec.file} (${(src.L.length / sr).toFixed(2)}s)`)
  const len = Math.min(n, src.L.length - o), fo = Math.min(1440, len)
  for (let i = Math.max(0, -o); i < len; i++) { const w = g * Math.min(1, o > 0 ? i / 240 : 1, (len - 1 - i) / fo); L[i] = src.L[o + i] * w; R[i] = src.R[o + i] * w }
  const an = analyse(L, R, sr, dur, { detect: true })
  if (!spec.add) return { sr, L, R, dur, events: an.events, feats: an.feats, nFeat: an.nFeat, bpm: an.bpm }
  const a = new ScoreImpl(dur); if (an.bpm) { a.bpm = an.bpm; a.tempoSet = false } a.events.push(...an.events); a.master({ normalise: false, peak: 1.4 }); run(spec.add, a)
  const s = a.render(); for (let i = 0; i < n; i++) { s.L[i] += L[i]; s.R[i] += R[i] } finish(s.L, s.R, { normalise: false, peak: 0.98 })
  const mix = analyse(s.L, s.R, sr, dur)
  for (let f = 0; f < an.nFeat; f++) for (const k of ['beat', 'phase']) mix.feats[f * STRIDE + featIndex(k)] = an.feats[f * STRIDE + featIndex(k)]
  return { sr, L: s.L, R: s.R, dur, events: s.events, feats: mix.feats, nFeat: mix.nFeat, bpm: an.bpm }
}
function run(fn: (a: Score) => void, a: Score) { const r: any = fn(a); if (r && typeof r.then === 'function') throw new Error('audio scores must be synchronous') }
/** everything downstream is 48 kHz */
function resample(s: { sr: number; L: Float32Array; R: Float32Array }) {
  if (s.sr === 48000) return s
  const k = s.sr / 48000, n = Math.floor(s.L.length / k), W = 16, fc = Math.min(1, 1 / k) * 0.97
  const go = (x: Float32Array) => { const y = new Float32Array(n); for (let i = 0; i < n; i++) { const p = i * k, c = Math.floor(p); let a = 0; for (let j = c - W + 1; j <= c + W; j++) { const d = p - j, q = Math.PI * d * fc, u = d / W; if (u > -1 && u < 1) a += (x[j] ?? 0) * (Math.abs(q) < 1e-6 ? 1 : Math.sin(q) / q) * (0.5 + 0.5 * Math.cos(Math.PI * u)) } y[i] = a * fc } return y }
  return { sr: 48000, L: go(s.L), R: go(s.R) }
}
