// Signals: every animatable value in MoonView is a number, an array, or a function of the frame.
import type { Frame } from './types.ts'

export type Sig<T = number> = T | ((f: Frame) => T)
export type Ease = keyof typeof ease | ((x: number) => number)

export const TAU = Math.PI * 2
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k
export const remap = (x: number, a: number, b: number, c = 0, d = 1) => c + (d - c) * clamp((x - a) / (b - a))
export const smooth = (a: number, b: number, x: number) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k) }
export const fract = (x: number) => x - Math.floor(x)

/** Evaluate a signal (recursively through arrays). */
export function ev(s: any, f: Frame): any {
  if (typeof s === 'function') return ev(s(f), f)
  if (Array.isArray(s)) return s.map(x => ev(x, f))
  return s
}

const pw = (n: number) => ({
  in: (x: number) => x ** n,
  out: (x: number) => 1 - (1 - x) ** n,
  io: (x: number) => (x < 0.5 ? 2 ** (n - 1) * x ** n : 1 - (-2 * x + 2) ** n / 2),
})
const q = pw(2), c = pw(3), qi = pw(5)
export const ease = {
  linear: (x: number) => x,
  hold: (x: number) => (x < 1 ? 0 : 1),
  smooth: (x: number) => x * x * (3 - 2 * x),
  smoother: (x: number) => x * x * x * (x * (6 * x - 15) + 10),
  in: q.in, out: q.out, inOut: q.io,
  inCubic: c.in, outCubic: c.out, inOutCubic: c.io,
  inQuint: qi.in, outQuint: qi.out, inOutQuint: qi.io,
  inExpo: (x: number) => (x <= 0 ? 0 : 2 ** (10 * x - 10)),
  outExpo: (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)),
  inOutExpo: (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x < 0.5 ? 2 ** (20 * x - 10) / 2 : (2 - 2 ** (-20 * x + 10)) / 2),
  outBack: (x: number) => 1 + 2.70158 * (x - 1) ** 3 + 1.70158 * (x - 1) ** 2,
  inBack: (x: number) => 2.70158 * x ** 3 - 1.70158 * x ** 2,
  outElastic: (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : 2 ** (-10 * x) * Math.sin((x * 10 - 0.75) * (TAU / 3)) + 1),
  /** Critically-flavoured spring: fast attack, one soft overshoot. */
  spring: (x: number) => (x >= 1 ? 1 : 1 - Math.exp(-6 * x) * Math.cos(9 * x)),
}
export const easing = (e: Ease | undefined) => (typeof e === 'function' ? e : ease[e ?? 'smooth'])

const tOf = (f: Frame | number) => (typeof f === 'number' ? f : f.t)
type Val = number | number[]
const mixv = (a: Val, b: Val, k: number): Val =>
  Array.isArray(a) ? a.map((x, i) => lerp(x, (b as number[])[i], k)) : lerp(a, b as number, k)

/**
 * Keyframes. `key([0, 1], [2, 5, 'outCubic'], [4, 0])` — each entry is [time, value, ease-into-it].
 * Returns a function usable as a signal or called with a plain time in seconds.
 */
export function key(...ks: ([number, Val] | [number, Val, Ease])[]): (f: Frame | number) => any {
  return f => {
    const t = tOf(f)
    if (t <= ks[0][0]) return ks[0][1]
    for (let i = 1; i < ks.length; i++) {
      if (t < ks[i][0]) {
        const [t0, v0] = ks[i - 1], [t1, v1, e] = ks[i]
        return mixv(v0, v1, easing(e)((t - t0) / (t1 - t0)))
      }
    }
    return ks[ks.length - 1][1]
  }
}
/** Loop a signal with a period: `loop(4, key(...))`. */
export const loop = (period: number, s: (f: any) => any) => (f: Frame | number) => s(((tOf(f) % period) + period) % period)
/** Exponentially decaying hits at given times: `pulses([0.5, 1, 1.5], 0.2)`. */
export const pulses = (times: number[], decay = 0.25, attack = 0.005) => (f: Frame | number) => {
  const t = tOf(f)
  let s = 0
  for (const x of times) if (t >= x) s += Math.min(1, (t - x) / attack) * Math.exp(-(t - x) / decay)
  return s
}
/** Trapezoid gate: 0 → 1 → 0 with soft edges. */
export const gate = (a: number, b: number, fadeIn = 0.3, fadeOut = fadeIn) => (f: Frame | number) => {
  const t = tOf(f)
  return smooth(a, a + Math.max(fadeIn, 1e-5), t) * (1 - smooth(b - Math.max(fadeOut, 1e-5), b, t))
}
/** Deterministic 0..1 hash of a number. */
export const hash = (n: number) => { let x = (Math.imul(n | 0, 747796405) + 2891336453) >>> 0; x = Math.imul((x >>> ((x >>> 28) + 4)) ^ x, 277803737) >>> 0; return (((x >>> 22) ^ x) >>> 0) / 4294967296 }
/** Smooth 1D value noise in -1..1. */
export const wobble = (x: number, seed = 0) => {
  const i = Math.floor(x), k = fract(x), s = k * k * k * (k * (6 * k - 15) + 10)
  return lerp(hash(i + seed * 7919), hash(i + 1 + seed * 7919), s) * 2 - 1
}
/** Seeded random generator for scene setup code. */
export const rng = (seed = 1) => { let i = seed * 1000003; return () => hash(i++) }
