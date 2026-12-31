/**
 * Per-frame analysis features, stored at FEAT_RATE Hz, window centred on the frame time (no latency). Order is the WGSL layout.
 * All are 0..1, 0 in silence, normalised to the loud parts of this track — except `pan` (-1 left … 1 right) and `peak` (absolute |z|).
 * - `rms` loudness · `low` <150 Hz · `mid` · `high` >2.5 kHz · `peak` largest |L+iR| within the frame
 * - `onset` spikes to 1 on attacks then decays (~0.2 s) · `flux` the same without decay
 * - `centroid` brightness, log 30 Hz–16 kHz · `width` 0 mono … 1 circle/decorrelated · `pitch` log f0, 30 Hz–2 kHz (held through unpitched parts)
 * - `beat` pulse on each tracked beat · `phase` 0..1 saw between beats (both 0 when there is no pulse)
 * - `x0 x1 x2` slow, zero-phase smoothings of low, mid, high: good for camera and mood
 */
export const FEATS = ['rms', 'low', 'mid', 'high', 'onset', 'centroid', 'width', 'pan', 'peak', 'flux', 'pitch', 'beat', 'phase', 'x0', 'x1', 'x2'] as const
export const FEAT_RATE = 60
/** log-spaced spectrum bands (30 Hz – 16 kHz) following the 16 scalar features; 0..1 = 60 dB */
export const BANDS = 64
export const STRIDE = FEATS.length + BANDS

/** `f.hit(name)` decays from every event with that name. Extra fields are the arguments of the call that made it. */
export interface AudioEvent { name: string; t: number; [k: string]: any }
export interface AudioTrack {
  sr: number
  L: Float32Array; R: Float32Array
  dur: number
  events: AudioEvent[]
  /** nFrames × STRIDE */
  feats: Float32Array
  nFeat: number
  silent?: boolean
  /** tempo: declared by the score or detected; absent when there is no clear pulse */
  bpm?: number
}
export type { Score } from './score.ts'
