// Memoised views of a scene over time: past/future frames, param ranges, waveform peaks, event lists. All keyed by the engine or the track.
import type { Frame } from '../types.ts'
import type { AudioEvent, AudioTrack } from '../audio/types.ts'
import { featIndex } from '../audio/index.ts'
import { clamp, hash } from '../signal.ts'

/** what a graph can plot: a param name ('k', 'pos.1'), an audio feature ('rms'), or any function of the frame */
export type Curve = string | ((f: Frame) => number)

const memo = new WeakMap<object, Map<string, any>>()
export function once<T>(owner: object, key: string, make: () => T): T {
  let m = memo.get(owner); if (!m) memo.set(owner, (m = new Map()))
  if (!m.has(key)) { if (m.size > 6000) m.clear(); m.set(key, make()) }
  return m.get(key)
}
/** the frame nearest to t, evaluated once and kept */
export const frameAt = (f: Frame, t: number): Frame => { const n = Math.round(clamp(t, 0, f.dur) * f.fps); return n === f.n ? f : once(f.at, `f${n}`, () => f.at(n / f.fps)) }

export function sample(f: Frame, c: Curve, t = f.t): number {
  if (typeof c !== 'string') return +c(frameAt(f, t)) || 0
  const [name, i] = c.split('.')
  if (name in f.P) { const v = frameAt(f, t).P[name]; return Array.isArray(v) ? +(v[+(i ?? 0)] ?? 0) : +v || 0 }
  return featIndex(name) >= 0 ? f.feat(name, clamp(t, 0, f.dur)) : 0
}
/** min/max of a curve over the whole scene, never degenerate */
export function range(f: Frame, c: Curve): [number, number] {
  const go = (): [number, number] => {
    let a = Infinity, b = -Infinity
    for (let i = 0; i <= 160; i++) { const v = sample(f, c, (i / 160) * f.dur); if (v < a) a = v; if (v > b) b = v }
    return b - a < 1e-9 ? [a - 0.5, a + 0.5] : [a, b]
  }
  return typeof c === 'string' ? once(f.at, `r${c}`, go) : go()
}
/** 0..1 : how much a param is moving right now, relative to its range */
export const activity = (f: Frame, c: string) => { const [a, b] = range(f, c); return clamp((Math.abs(sample(f, c, f.t + 0.05) - sample(f, c, f.t - 0.15)) / (b - a)) * 40) }

/** loudness envelope in `n` bins, 0..1. Silent scenes get their motion energy instead: how fast the params move. */
export function envelope(f: Frame, n: number): Float32Array {
  const au = f.audio
  if (!au.silent && au.L.length > n) return once(au, `peaks${n}`, () => {
    const out = new Float32Array(n), N = Math.min(au.L.length, Math.ceil(f.dur * au.sr)), per = N / n, step = Math.max(1, Math.floor(per / 400)); let top = 1e-6
    for (let i = 0; i < n; i++) { let m = 0; for (let j = Math.floor(i * per), e = (i + 1) * per; j < e; j += step) { const v = Math.max(Math.abs(au.L[j]), Math.abs(au.R[j])); if (v > m) m = v } out[i] = m; if (m > top) top = m }
    return out.map(x => x / top)
  })
  return once(f.at, `motion${n}`, () => {
    const out = new Float32Array(n), ks = Object.keys(f.P); let top = 1e-6
    for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n) * f.dur; for (const k of ks) { const [a, b] = range(f, k); out[i] += Math.abs(sample(f, k, t + 0.15) - sample(f, k, t - 0.15)) / (b - a) } if (out[i] > top) top = out[i] }
    return out.map(x => 0.04 + 0.96 * Math.sqrt(x / top))
  })
}

/** audio events in time order, without the metronome ('beat') when there is anything else. A silent scene still has events: every time a param crosses a quarter of its range. */
export function eventsOf(f: Frame): AudioEvent[] {
  if (f.audio.events.length) return once(f.audio, 'events', () => { const all = [...f.audio.events].sort((a, b) => a.t - b.t), own = all.filter(e => e.name !== 'beat'); return own.length ? own : all })
  return once(f.at, 'events', () => {
    const out: AudioEvent[] = [], N = Math.min(1200, Math.round(f.dur * 30))
    for (const k of Object.keys(f.P)) {
      const [a, b] = range(f, k); let last = -1
      for (let i = 0; i <= N; i++) { const t = (i / N) * f.dur, v = sample(f, k, t), q = Math.floor(((v - a) / (b - a)) * 4 + 1e-6); if (last >= 0 && q !== last) out.push({ name: k, t, v }); last = q }
    }
    return out.sort((x, y) => x.t - y.t)
  })
}
/** index of the first event at or after t */
export function after(ev: AudioEvent[], t: number) { let a = 0, b = ev.length; while (a < b) { const m = (a + b) >> 1; if (ev[m].t < t) a = m + 1; else b = m } return a }

export const fix = (v: number, digits?: number) => { const a = Math.abs(v); const s = v.toFixed(digits ?? (a < 10 ? 3 : a < 100 ? 2 : a < 1000 ? 1 : 0)); return /^-0\.?0*$/.test(s) ? s.slice(1) : s }
/** compact number for call-like labels: 0.25, 60, 1.5 */
export const brief = (v: any) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(Math.abs(v) < 10 ? 2 : 0))) : String(v))
/** `kick(0.25, 0.95)` — the event as the call that made it. Shows up to two short scalar fields, or the time if there are none. */
export function eventText(e: AudioEvent): string {
  if (typeof e.text === 'string') return e.text
  const a = Object.keys(e).filter(k => k !== 't' && k !== 'name' && (typeof e[k] === 'number' || (typeof e[k] === 'string' && e[k].length < 8))).slice(0, 2).map(k => brief(e[k]))
  return `${e.name}(${a.length ? a.join(', ') : brief(e.t)})`
}
/** Stack labels of a scrolling ribbon in rows once and for all, so they never jump. -1 = no room. */
export const stack = (owner: object, ev: AudioEvent[], pps: number, cw: number, rows: number) => once(owner, `st${ev.length},${ev[0]?.t},${pps},${cw},${rows},${ev[0]?.name}`, () => {
  const end = new Array(rows).fill(-1e9)
  return ev.map(e => { const x = e.t * pps, r = end.findIndex(v => v <= x); if (r >= 0) end[r] = x + eventText(e).length * cw + 14; return r })
})
/** Scatter labels over a w×h area so that no two alive at the same time overlap. */
export const scatter = (owner: object, ev: AudioEvent[], w: number, h: number, cw: number, lead: number, life: number) => once(owner, `sc${ev.length},${ev[0]?.t},${ev[0]?.name},${w | 0},${h | 0},${cw},${life}`, () => {
  const rows = Math.max(1, Math.floor(h / lead)), pos: ([number, number] | null)[] = []
  ev.forEach((e, i) => {
    const tw = eventText(e).length * cw; let got: [number, number] | null = null
    for (let k = 0; k < 14 && !got && tw < w; k++) {
      const x = Math.round(hash(i * 31 + k * 7 + 1) * (w - tw)), y = Math.floor(hash(i * 17 + k * 13 + 5) * rows) * lead + lead; let ok = true
      for (let j = i - 1; j >= 0 && ev[j].t > e.t - life && ok; j--) { const p = pos[j]; if (p && p[1] === y && x < p[0] + eventText(ev[j]).length * cw + cw * 2 && p[0] < x + tw + cw * 2) ok = false }
      if (ok) got = [x, y]
    }
    pos.push(got)
  })
  return pos
})
export type { AudioTrack }
