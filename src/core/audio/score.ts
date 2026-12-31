// Score: a deterministic offline synthesiser where sound is a drawing.
// Every sample is one complex number z = L + iR. A partial a·exp(i·2π·f·t) is a circle; opposite senses of rotation make stars.
// All processing (filters, reverb, delay, limiter) is complex-linear or radial, so the figure on the scope survives the mix.
import { fftOf } from './fft.ts'
import type { AudioEvent } from './types.ts'

const SR = 48000, TAU = Math.PI * 2, K = 16, DEG = Math.PI / 180
/** a number, or a function of absolute scene time in seconds — `key([0,55],[4,110])` works */
export type ASig = number | ((t: number) => number)
type XY = [number, number] | number[]
type Ctl = (t: number) => number

/** Options every voice accepts. */
export interface VoiceOpts {
  /** start, seconds (default 0) */ at?: number
  /** loudness = radius on the scope, 0..1 */ amp?: ASig
  /** reverb send 0..1 */ rev?: number
  /** delay send 0..1 (dotted eighth unless `a.delay({time})`) */ dly?: number
  /** rotate the whole voice by this many degrees on the scope */ turn?: number
  /** -1 left … 1 right. Squashes the figure: prefer `turn` */ pan?: number
  /** event name override, for `f.hit(name)` */ as?: string
  /** false: make sound but no event */ ev?: boolean
  /** extra fields stored on the event */ data?: Record<string, any>
}
export interface NoteOpts extends VoiceOpts {
  /** total seconds, release included: exactly silent at at+dur. Default: to the end of the scene */ dur?: number
  /** fade-in seconds */ attack?: number
  /** fade-out seconds, inside dur */ release?: number
}
export interface ToneOpts extends NoteOpts {
  /** Hz (default a.root) */ f?: ASig
  /** sense of rotation: +1 counter-clockwise, -1 clockwise */ s?: 1 | -1 | number
  /** starting angle, turns 0..1. Phase is locked to scene time, so separate tones in integer ratios always close */ phase?: number
  /** target Hz reached at the end, or steps `[[time, Hz], …]` each slid into over `slew` seconds */ glide?: number | [number, number][]
  /** seconds per glide step (default 0.12) */ slew?: number
  /** vibrato depth in semitones, or {rate: Hz, depth} */ vib?: number | { rate?: number; depth?: number }
  /** cents */ detune?: number
  /** the figure turns this many revolutions per second */ spin?: number
  /** amplitudes of harmonics 1,2,3… e.g. [1,.3,.1]: warmth, and petals */ harm?: number[]
}
export interface ChordOpts extends NoteOpts {
  /** fundamental in Hz (default a.root) */ base?: ASig
  /** partials as multiples of base. A negative ratio means clockwise. [1,-2] trefoil · [3,-4] 7-star · m:-n gives (m+n)-fold symmetry */ ratios?: number[]
  /** relative weights (default 1/√ratio) */ amps?: number[]
  /** ±1 per partial; default alternates +,-,+… unless a ratio is negative */ signs?: number[]
  /** seconds between partial entries, each one an event 'partial' {k} */ stagger?: number
  /** revolutions per second of the whole figure */ spin?: number
  /** slow drift of partials, cents: the figure breathes and never quite closes */ drift?: number
}
export interface DroneOpts extends ChordOpts {
  /** 0..1 how much the partials swell independently (default .5) */ move?: number
  /** level of low airy noise inside the drone (default .15) */ breath?: number
}
export interface PadOpts extends ChordOpts {
  /** cents between the three layers of each note (default 7) */ detune?: number
  /** 0..1 upper harmonics (default .35) */ bright?: number
}
export interface KickOpts extends VoiceOpts {
  /** Hz at the strike (300) */ f0?: number
  /** Hz it falls to (46) */ f1?: number
  /** seconds to -9 dB (.28) */ decay?: number
  /** seconds of the pitch fall (.035) */ sweep?: number
  /** 0..1 beater noise (.25) */ punch?: number
  /** 0..1 overtones so that it exists on phone speakers (.25) */ body?: number
  /** rotation */ s?: number
}
export interface HitOpts extends VoiceOpts {
  /** partial number × base = pitch; also handy on screen */ k?: number
  /** direction of the push, degrees: 0 = right (L), 90 = up (R) */ angle?: number
  /** seconds to -9 dB (.22) */ decay?: number
  /** Hz (default a.root) */ base?: number
  /** 0 = vibrates along a line, 1 = in a circle (.12) */ round?: number
  /** inharmonic overtone ratios: default wood-like [1, 2.76, 5.4] */ modes?: number[]
  /** 0..1 low knock (.5) */ thump?: number
}
export interface NoiseOpts extends VoiceOpts {
  dur?: number
  /** high-pass, Hz (300) */ lo?: ASig
  /** low-pass, Hz (8000) */ hi?: ASig
  /** degrees: noise along this line; omit for a round cloud. May be a signal */ angle?: ASig
  /** 'flat' soft edges · 'hit' fast then decays · 'swell' rises · 'arc' both · or (0..1)=>gain */ env?: 'flat' | 'hit' | 'swell' | 'arc' | ((x: number) => number)
  /** edge seconds for env 'flat' */ attack?: number; release?: number
}
export interface TickOpts extends VoiceOpts { /** Hz */ f?: number; /** seconds */ decay?: number; /** degrees */ angle?: number }
export interface SubOpts extends NoteOpts { /** Hz (default a.root/2) */ f?: ASig; /** overtones for small speakers 0..1 (.2) */ body?: number; s?: number; /** target Hz at the end */ glide?: number }
export interface PluckOpts extends VoiceOpts { /** Hz */ f?: number; /** seconds to -60 dB (2.5) */ decay?: number; /** 0..1 (.5) */ bright?: number; /** degrees: string plane; omit for a 3D string (closed curve relaxing into an ellipse) */ angle?: number }
export interface FmOpts extends NoteOpts {
  /** carrier Hz (`f` is an alias) */ carrier?: ASig; f?: ASig
  /** modulator / carrier (default 2). Integers close; 1.41 is a bell */ ratio?: number
  /** modulation depth in radians (2); decays with `bite` */ index?: ASig
  /** seconds for index to fall to 1/e; omit = constant */ bite?: number
  s?: number
}
export interface RiserOpts extends NoteOpts { /** Hz start/end of the tone */ f0?: number; f1?: number; /** 0..1 noise share (.6) */ air?: number }
export interface WhooshOpts extends VoiceOpts { dur?: number; /** 0..1 where the loudest moment sits (.5) */ apex?: number; /** Hz at the apex (3200) */ hi?: number; /** direction in degrees: number, or [from, to] sweep */ angle?: number | [number, number] }
export interface CloudOpts extends NoteOpts {
  /** grains per second */ density?: number
  /** Hz */ f?: number
  /** partials to pick from */ ratios?: number[]
  /** grain seconds */ grain?: number
}
export interface RainOpts extends NoteOpts { /** drops per second (60) */ density?: number; /** 0..1 hiss bed (.35) */ hiss?: number; /** Hz range of the drops */ lo?: number; hi?: number; /** push a 'drop' event per drop {f, angle} (max 400) */ drops?: boolean }
export interface ShapeOpts extends NoteOpts {
  /** traversals per second = pitch (default a.root/2) */ f?: ASig
  /** revolutions per second */ spin?: number
  /** second shape to morph into */ to?: ShapeSrc
  /** 0..1 morph signal (default: linear over dur) */ morph?: ASig
  /** 0..1 rounds corners, darkens the tone (.15) */ soft?: number
  /** centre and scale to radius 1 (default true for paths, false for functions) */ fit?: boolean
}
/** closed curve: (u 0..1) => [x,y], or points [[x,y],…], or several strokes [[[x,y],…],…]. y is up. */
export type ShapeSrc = ((u: number) => XY) | XY[] | XY[][]
export interface ReverbOpts { /** return level 0..1 (.6) */ mix?: number; /** seconds to -60 dB (2.6) */ decay?: number; /** .3 room … 2 cathedral */ size?: number; /** 0..1 darkness (.45) */ damp?: number; /** seconds */ predelay?: number; /** low cut Hz (110): keeps subs clean */ lo?: number }
export interface DelayOpts { /** seconds */ time?: number; /** 0..<1 (.45) */ feedback?: number; /** return (.6) */ mix?: number; /** 0..1 (.35) */ damp?: number; /** degrees the image turns at every echo (90) */ turn?: number }
export interface MasterOpts { /** false: keep absolute amps */ normalise?: boolean; /** ceiling of |z| (.9) */ peak?: number; /** extra push into the limiter, dB */ drive?: number; /** seconds of fade at the very end (.02) */ fade?: number }

const COMMON = ['at', 'amp', 'rev', 'dly', 'turn', 'pan', 'as', 'ev', 'data'], NOTE = [...COMMON, 'dur', 'attack', 'release']
const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const sm = (x: number) => { x = clamp(x); return x * x * (3 - 2 * x) }
const midi: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }

export class ScoreImpl {
  readonly sr = SR; readonly dur: number
  /** fundamental in Hz used by every voice when no pitch is given */ root = 110
  /** everything declared so far, unsorted */ events: AudioEvent[] = []
  /** @internal */ tempoSet = false
  private _bpm = 120; private N: number; private seed: number
  private L: Float32Array; private R: Float32Array // music
  private kL: Float32Array; private kR: Float32Array // kicks (never ducked)
  private vL: Float32Array; private vR: Float32Array // reverb send
  private dL?: Float32Array; private dR?: Float32Array // delay send
  private x = new Float64Array(8192); private y = new Float64Array(8192) // voice scratch
  private used = new Map<string, number>()
  private rv: ReverbOpts | null = {}; private dl: DelayOpts = {}
  private dk: { amount: number; release: number; by: string } | null = null
  private gains: ASig[] = []; private mutes: [number, number][] = []; private stops: [number, number][] = []; private marks = new Set<AudioEvent>(); private ms: MasterOpts = {}
  private rnd: () => number

  constructor(dur: number, seed = 1) {
    this.dur = dur; this.seed = seed; this.N = Math.max(2, Math.round(dur * SR))
    const b = () => new Float32Array(this.N)
    this.L = b(); this.R = b(); this.kL = b(); this.kR = b(); this.vL = b(); this.vR = b(); this.rnd = this.rng('rand', 0)
  }

  // ── time ────────────────────────────────────────────────────────────────────────────────────────────────
  /** tempo. Setting it also drives the `beat`/`phase` features and 'beat' events. */
  get bpm() { return this._bpm }
  set bpm(v: number) { if (!(v > 0)) throw new Error(`a.bpm must be positive, got ${v}`); this._bpm = v; this.tempoSet = true }
  /** beats → seconds: `a.beat(4)` */ beat(n = 1) { return (n * 60) / this._bpm }
  /** 4-beat bars → seconds */ bar(n = 1) { return this.beat(n * 4) }
  /** call fn(t, i) every `period` seconds in [from, to) */
  every(period: number, from: number, to: number, fn: (t: number, i: number) => void) {
    if (!(period > 0)) throw new Error('a.every: period must be > 0')
    for (let i = 0; ; i++) { const t = from + i * period; if (t >= to - 1e-9) break; fn(t, i) }
    return this
  }
  /** euclidean rhythm as booleans: `a.euclid(3, 8)` = x..x..x. */
  euclid(hits: number, steps: number, rotate = 0): boolean[] { return Array.from({ length: steps }, (_, i) => { const j = (((i + rotate) % steps) + steps) % steps; return (j * hits) % steps < hits }) }
  /** play a pattern: `a.pattern('x..x..x.', .125, 0, 8, (t, i) => a.tick(t))` loops it from..to; digits 1-9 pass velocity v 0..1. Also takes a.euclid(). */
  pattern(p: string | boolean[], step: number, from: number, to: number, fn: (t: number, i: number, v: number) => void) {
    const s = typeof p === 'string' ? [...p.replace(/[\s|]/g, '')].map(c => (c === 'x' || c === 'X' ? 1 : +c / 9 || 0)) : p.map(Number)
    let n = 0; return this.every(step, from, to, (t, i) => { const v = s[i % s.length]; if (v) fn(t, n++, v) })
  }
  /** seeded random in [a, b) */ rand(a = 1, b?: number) { return b === undefined ? this.rnd() * a : a + (b - a) * this.rnd() }
  /** seeded choice */ pick<T>(xs: T[]): T { return xs[Math.floor(this.rnd() * xs.length)] }
  /** 'A2' 'F#3' 'Eb1' → Hz */
  note(n: string) { const m = /^([a-g])([#b]*)(-?\d)$/i.exec(n); if (!m) throw new Error(`a.note: "${n}" is not a note like "A2" or "F#3"`); let k = midi[m[1].toLowerCase()] + 12 * (+m[3] + 1); for (const c of m[2]) k += c === '#' ? 1 : -1; return 440 * 2 ** ((k - 69) / 12) }
  /** purely visual event */
  mark(name: string, t: number, data: Record<string, any> = {}) { if (typeof t !== 'number' || !Number.isFinite(t)) throw new Error(`a.mark(name, t): t is ${t}`); const e = { ...data, name, t }; this.marks.add(e); this.events.push(e); return this }
  /** run fn for each event of that name declared so far (with {file, add}: 'kick' 'hat' 'onset' 'beat' of the music) */
  on(name: string, fn: (t: number, e: AudioEvent, i: number) => void) { this.events.filter(e => e.name === name).forEach((e, i) => fn(e.t, e, i)); return this }

  // ── plumbing ────────────────────────────────────────────────────────────────────────────────────────────
  private args(m: string, pos: string[], a: any[], keys: string[], def: any): any {
    let o: any = {}
    a.forEach((v, i) => { if (v && typeof v === 'object') o = { ...o, ...v }; else if (v !== undefined) { if (!pos[i]) throw new Error(`a.${m}: expects ${pos.length ? `(${pos.join(', ')}, {…})` : 'an options object {…}'}`); o[pos[i]] = v } })
    for (const k in o) if (!keys.includes(k) && !COMMON.includes(k)) throw new Error(`a.${m}: unknown option "${k}". Options: ${[...new Set([...keys, ...COMMON])].join(', ')}`)
    for (const k in o) if (o[k] === undefined) delete o[k]
    o = { at: 0, amp: 0.5, rev: 0.15, dly: 0, ...def, ...o }
    if (keys.includes('dur')) o.dur ??= Math.max(0, this.dur - o.at)
    for (const k in o) { const v = o[k]; if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`a.${m}: ${k} is ${v}`) }
    if (typeof o.at !== 'number') throw new Error(`a.${m}: at must be seconds, got ${typeof o.at}`)
    if (keys.includes('dur') && typeof o.dur !== 'number') throw new Error(`a.${m}: dur must be seconds, got ${typeof o.dur}`)
    return o
  }
  /** event + scratch + control helpers for one voice; returns null when nothing falls inside the scene */
  private voice(m: string, o: any, dur: number, extra: any = {}) {
    if (o.ev !== false) { const e: any = { ...extra, name: o.as ?? m, t: o.at }; for (const k in o) if (typeof o[k] !== 'function' && !['at', 'as', 'ev', 'data', 'rev', 'dly'].includes(k)) e[k] ??= o[k]; Object.assign(e, o.data); this.events.push(e) }
    const i0 = Math.round(o.at * SR), n = Math.min(Math.ceil(dur * SR), this.N - i0)
    if (n <= 0 || i0 + n <= 0) return null
    if (this.x.length < n) { this.x = new Float64Array(n + 4096); this.y = new Float64Array(n + 4096) } else { this.x.fill(0, 0, n); this.y.fill(0, 0, n) }
    return { i0, n, at: o.at as number }
  }
  private sig(m: string, k: string, v: any, at: number): Ctl {
    if (typeof v === 'function') { const x = v(at); if (!Number.isFinite(x)) throw new Error(`a.${m}: ${k} is a function that returned ${x} at t=${at}. Audio signals receive plain seconds: t => …`); return t => v(at + t) }
    if (typeof v !== 'number') throw new Error(`a.${m}: ${k} must be a number or t => number, got ${JSON.stringify(v)}`)
    return () => v
  }
  private env(o: any): Ctl { const { dur } = o; let { attack: a, release: r } = o; if (a + r > dur) { const k = dur / (a + r); a *= k; r *= k } return t => sm(t / Math.max(a, 1e-4)) * sm((dur - t) / Math.max(r, 1e-4)) }
  private rng(name: string, at: number) {
    const id = `${name}@${Math.round(at * 1e4)}`, c = this.used.get(id) ?? 0; this.used.set(id, c + 1)
    let h = 2166136261 ^ Math.imul(this.seed, 0x9e3779b1); for (const ch of id + '#' + c) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
    return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  }
  /** add amp·exp(iθ), θ' = 2π·freq (signed Hz). flat<1 squashes the circle towards the x axis. */
  private osc(from: number, to: number, amp: Ctl, freq: Ctl, th = 0, flat = 1) {
    const { x, y } = this
    let g0 = amp(0), c = 0, s = 0
    for (let i = from; i < to; i += K) {
      const e = Math.min(i + K, to), t = (i - from) / SR, g1 = amp(t + K / SR), d = (TAU * freq(t + K / 2 / SR)) / SR, dc = Math.cos(d), ds = Math.sin(d), dg = (g1 - g0) / K
      c = Math.cos(th); s = Math.sin(th)
      if (g0 !== 0 || g1 !== 0) { let g = g0; for (let j = i; j < e; j++) { x[j] += g * c; y[j] += g * s * flat; const q = c * dc - s * ds; s = s * dc + c * ds; c = q; g += dg } }
      th = (th + d * (e - i)) % TAU; g0 = g1
    }
  }
  /** complex (or directional) band-passed noise with rms ≈ .35·amp */
  private nz(n: number, amp: Ctl, lo: Ctl, hi: Ctl, rnd: () => number, angle?: Ctl) {
    const { x, y } = this, z = new Float64Array(8), q = 1.3
    let h = (rnd() * 4294967296) | 1, g0 = amp(0)
    for (let i = 0; i < n; i += K) {
      const t = i / SR, e = Math.min(i + K, n), g1 = amp(t + K / SR), fl = clamp(lo(t), 5, 20000), fh = clamp(hi(t), fl * 1.05, 21000), dg = (g1 - g0) / K
      const a = Math.tan((Math.PI * fl) / SR), a1 = 1 / (1 + a * (a + q)), b = Math.tan((Math.PI * fh) / SR), b1 = 1 / (1 + b * (b + q)), nrm = 0.6 / Math.sqrt(clamp((fh - fl * 0.9) / 24000, 0.0004, 1))
      const an = angle ? angle(t) * DEG : 0, ca = Math.cos(an) * 1.41, sa = Math.sin(an) * 1.41
      let g = g0 * nrm
      for (let j = i; j < e; j++) {
        h ^= h << 13; h ^= h >>> 17; h ^= h << 5; let u = h * 4.6566e-10
        let v1 = a1 * (z[0] + a * (u - z[1])), v2 = z[1] + a * v1; z[0] = 2 * v1 - z[0]; z[1] = 2 * v2 - z[1]; u -= q * v1 + v2
        v1 = b1 * (z[2] + b * (u - z[3])); v2 = z[3] + b * v1; z[2] = 2 * v1 - z[2]; z[3] = 2 * v2 - z[3]
        const p = v2 * g
        if (angle) { x[j] += p * ca; y[j] += p * sa } else {
          h ^= h << 13; h ^= h >>> 17; h ^= h << 5; u = h * 4.6566e-10
          v1 = a1 * (z[4] + a * (u - z[5])); v2 = z[5] + a * v1; z[4] = 2 * v1 - z[4]; z[5] = 2 * v2 - z[5]; u -= q * v1 + v2
          v1 = b1 * (z[6] + b * (u - z[7])); v2 = z[7] + b * v1; z[6] = 2 * v1 - z[6]; z[7] = 2 * v2 - z[7]
          x[j] += p; y[j] += v2 * g
        }
        g += dg * nrm
      }
      g0 = g1
    }
  }
  private commit(v: { i0: number; n: number }, o: any, kick = false) {
    const { x, y } = this, { i0, n } = v, th = (o.turn ?? 0) * DEG, c = Math.cos(th), s = Math.sin(th), p = clamp(o.pan ?? 0, -1, 1), gl = Math.min(1, 1 - p), gr = Math.min(1, 1 + p)
    const L = kick ? this.kL : this.L, R = kick ? this.kR : this.R, { vL, vR } = this, rev = o.rev, dly = o.dly
    if (dly && !this.dL) { this.dL = new Float32Array(this.N); this.dR = new Float32Array(this.N) }
    const { dL, dR } = this
    for (let j = Math.max(0, -i0), i = i0 + j; j < n; j++, i++) {
      const a = (x[j] * c - y[j] * s) * gl, b = (x[j] * s + y[j] * c) * gr
      L[i] += a; R[i] += b
      if (rev) { vL[i] += a * rev; vR[i] += b * rev }
      if (dly) { dL![i] += a * dly; dR![i] += b * dly }
    }
    return this
  }

  // ── voices ──────────────────────────────────────────────────────────────────────────────────────────────
  /** One rotating partial: a circle. Combine integer ratios with opposite `s` for figures. */
  tone(o: ToneOpts): this {
    const p = this.args('tone', [], [o], [...NOTE, 'f', 's', 'phase', 'glide', 'slew', 'vib', 'detune', 'spin', 'harm'], { f: this.root, s: 1, phase: 0, attack: 0.03, release: 0.12, slew: 0.12, spin: 0, detune: 0, rev: 0.08 })
    const v = this.voice('tone', p, p.dur); if (!v) return this
    const amp = this.sig('tone', 'amp', p.amp, p.at), env = this.env(p), fr = this.pitch('tone', p, p.f), harm: number[] = p.harm ?? [1]
    harm.forEach((h, i) => { if (h) this.osc(0, v.n, t => h * amp(t) * env(t), t => p.s * (i + 1) * fr(t) + p.spin, (p.phase + p.s * (i + 1) * fr(0) * p.at) % 1 * TAU) })
    return this.commit(v, p)
  }
  private pitch(m: string, p: any, f: any): Ctl {
    const f0 = this.sig(m, 'f', f, p.at), det = 2 ** ((p.detune ?? 0) / 1200), vb = typeof p.vib === 'number' ? { depth: p.vib } : p.vib, gl = p.glide
    let g = f0
    if (typeof gl === 'number') g = t => { const a = f0(t); return a * (gl / a) ** sm(t / p.dur) }
    else if (Array.isArray(gl)) g = t => { let l = Math.log(f0(t)); for (const [tt, ff] of gl) { const k = sm((t + p.at - tt) / p.slew); if (k > 0) l += (Math.log(ff) - l) * k } return Math.exp(l) }
    return vb ? t => det * g(t) * 2 ** ((sm(t / 0.6) * (vb.depth ?? 0.2) * Math.sin(TAU * (vb.rate ?? 5) * t)) / 12) : det === 1 ? g : t => det * g(t)
  }
  private partials(p: any) {
    const r: number[] = p.ratios, neg = r.some(x => x < 0), w = r.map((x, i) => Math.abs(p.amps?.[i] ?? Math.sqrt(Math.abs(r[0] / x)))), sum = w.reduce((a, b) => a + b, 0) || 1
    return r.map((x, i) => ({ k: Math.abs(x), s: p.signs?.[i] ?? (neg ? Math.sign(x) : i % 2 ? -1 : 1), a: w[i] / sum }))
  }
  /** Ratio partials that draw one closed figure. `a.chord({ base: 110, ratios: [3, 4] })` = 7-point star. */
  chord(o: ChordOpts): this {
    const p = this.args('chord', [], [o], [...NOTE, 'base', 'ratios', 'amps', 'signs', 'stagger', 'spin', 'drift'], { base: this.root, ratios: [1, 2], attack: 0.04, release: 0.3, stagger: 0, spin: 0, drift: 0, rev: 0.08 })
    const v = this.voice('chord', p, p.dur); if (!v) return this
    const b = this.sig('chord', 'base', p.base, p.at), amp = this.sig('chord', 'amp', p.amp, p.at), env = this.env(p), rnd = this.rng('chord', p.at)
    this.partials(p).forEach(({ k, s, a }, i) => {
      const st = i * p.stagger, dr = p.drift ? 2 ** (((rnd() - 0.5) * 2 * p.drift) / 1200) : 1
      if (p.stagger && p.ev !== false) this.events.push({ name: 'partial', t: p.at + st, k: s * k, i })
      this.osc(0, v.n, t => a * amp(t) * env(t) * (st ? sm((t - st) / Math.max(0.03, p.attack)) : 1), t => s * k * dr * b(t) + p.spin, (s * k * b(0) * p.at) % 1 * TAU)
    })
    return this.commit(v, p)
  }
  /** Long living chord: every partial swells on its own, over a low breath of noise. */
  drone(o: DroneOpts = {}): this {
    const p = this.args('drone', [], [o], [...NOTE, 'base', 'f', 'ratios', 'amps', 'signs', 'stagger', 'spin', 'drift', 'move', 'breath'], { base: (o as any).f ?? this.root / 2, ratios: [1, 2, 3, 5, 8], attack: 1.2, release: 1.2, stagger: 0, spin: 0, drift: 4, move: 0.5, breath: 0.15, rev: 0.3 })
    const v = this.voice('drone', p, p.dur); if (!v) return this
    const b = this.sig('drone', 'base', p.base, p.at), amp = this.sig('drone', 'amp', p.amp, p.at), env = this.env(p), rnd = this.rng('drone', p.at)
    this.partials(p).forEach(({ k, s, a }, i) => {
      const dr = i ? 2 ** (((rnd() - 0.5) * 2 * p.drift) / 1200) : 1, r1 = 0.05 + 0.12 * rnd(), r2 = 0.17 + 0.2 * rnd(), q1 = rnd() * TAU, q2 = rnd() * TAU, m = p.move * (i ? 1 : 0.3), st = i * p.stagger
      this.osc(0, v.n, t => a * amp(t) * env(t) * (1 - m * (0.5 + 0.3 * Math.sin(TAU * r1 * t + q1) + 0.2 * Math.sin(TAU * r2 * t + q2))) * (st ? sm((t - st) / 0.5) : 1), t => s * k * dr * b(t) + p.spin, (s * k * b(0) * p.at) % 1 * TAU)
    })
    if (p.breath) this.nz(v.n, t => p.breath * amp(t) * env(t) * (0.7 + 0.3 * Math.sin(TAU * 0.13 * t)), t => b(t) * 1.5, t => b(t) * 12 * (1 + 0.5 * Math.sin(TAU * 0.09 * t)), rnd)
    return this.commit(v, p)
  }
  /** Soft wide chord, three detuned layers per note with rolled-off harmonics, mostly reverb. */
  pad(o: PadOpts = {}): this {
    const p = this.args('pad', [], [o], [...NOTE, 'base', 'f', 'ratios', 'amps', 'signs', 'stagger', 'spin', 'drift', 'detune', 'bright'], { base: (o as any).f ?? this.root, ratios: [1, 1.5, 2, 2.5], attack: 1.5, release: 2, stagger: 0, spin: 0, detune: 7, bright: 0.35, amp: 0.35, rev: 0.6 })
    const v = this.voice('pad', p, p.dur); if (!v) return this
    const b = this.sig('pad', 'base', p.base, p.at), amp = this.sig('pad', 'amp', p.amp, p.at), env = this.env(p), rnd = this.rng('pad', p.at)
    this.partials(p).forEach(({ k, s, a }, i) => { for (let l = -1; l <= 1; l++) for (let h = 1; h <= 4; h++) {
      const g = (a / 3) * (h > 1 ? (p.bright * 0.8) ** (h - 1) : 1), det = 2 ** ((l * p.detune * (0.8 + 0.4 * rnd())) / 1200), r = 0.07 + 0.15 * rnd(), q = rnd() * TAU, st = i * p.stagger
      if (g > 1e-3) this.osc(0, v.n, t => g * amp(t) * env(t) * (0.75 + 0.25 * Math.sin(TAU * r * t + q)) * (st ? sm((t - st) / 0.5) : 1), t => (l === 0 ? s : -s * l) * k * h * det * b(t) + p.spin, rnd() * TAU)
    } })
    return this.commit(v, p)
  }
  /** Pitch-swept phasor: a spiral collapsing from |z|=amp. Drives `a.duck()`. */
  kick(at?: number | KickOpts, amp?: number, o?: KickOpts): this {
    const p = this.args('kick', ['at', 'amp'], [at, amp, o], ['f0', 'f1', 'decay', 'sweep', 'punch', 'body', 's'], { amp: 0.9, f0: 300, f1: 46, decay: 0.28, sweep: 0.035, punch: 0.25, body: 0.25, s: 1, rev: 0.05 })
    const v = this.voice('kick', p, p.decay * 5); if (!v) return this
    const A = this.sig('kick', 'amp', p.amp, p.at)(0), dur = p.decay * 5, e = (t: number) => A * sm(t / 0.0025) * Math.exp(-t / p.decay) * sm((dur - t) / 0.1), f = (t: number) => p.f1 + (p.f0 - p.f1) * Math.exp(-t / p.sweep)
    const m = 1 / (1 + p.body * 0.6)
    this.osc(0, v.n, t => e(t) * m, t => p.s * f(t))
    if (p.body) { this.osc(0, v.n, t => e(t) * m * p.body * 0.6 * Math.exp(-t / (p.decay * 0.6)), t => 2 * p.s * f(t)); this.osc(0, v.n, t => e(t) * m * p.body * 0.35 * Math.exp(-t / (p.decay * 0.35)), t => -3 * p.s * f(t)) }
    if (p.punch) this.nz(Math.min(v.n, 1440), t => A * p.punch * 0.8 * sm(t / 0.0008) * Math.exp(-t / 0.005), () => 500, () => 4500, this.rng('kick', p.at))
    return this.commit(v, p, true)
  }
  /** A struck resonance pushed towards `angle`: a spike on the scope. */
  hit(at?: number | HitOpts, k?: number, angle?: number, o?: HitOpts): this {
    const p = this.args('hit', ['at', 'k', 'angle'], [at, k, angle, o], ['k', 'angle', 'decay', 'base', 'round', 'modes', 'thump'], { k: 4, angle: 0, decay: 0.22, base: this.root, round: 0.12, modes: [1, 2.76, 5.4], thump: 0.5, rev: 0.45 })
    const dur = p.decay * 6, v = this.voice('hit', p, dur); if (!v) return this
    const A = this.sig('hit', 'amp', p.amp, p.at)(0), f = p.k * p.base
    p.modes.forEach((m: number, i: number) => { if (f * m < 18000) this.osc(0, v.n, t => ((A * 0.8) / (1 + i) ** 2.2) * sm(t / 0.0015) * Math.exp((-t * (1 + i * 1.6)) / p.decay) * sm((dur - t) / 0.05), () => f * m, -Math.PI / 2, p.round) })
    if (p.thump) { const T = 0.007; for (let j = 0, n = Math.min(v.n, 4800); j < n; j++) { const u = j / SR / T; this.x[j] += A * p.thump * u * Math.exp(1 - u) * (1 - 0.25 * u) } }
    return this.commit(v, { ...p, turn: (p.turn ?? 0) + p.angle })
  }
  /** Band-passed noise burst or bed; a cloud, or a brush along `angle`. */
  noise(at?: number | NoiseOpts, dur?: number, amp?: number, o?: NoiseOpts): this {
    const p = this.args('noise', ['at', 'dur', 'amp'], [at, dur, amp, o], ['dur', 'lo', 'hi', 'angle', 'env', 'attack', 'release'], { dur: 0.25, amp: 0.3, lo: 300, hi: 8000, env: 'flat', attack: 0.004, release: 0.06, rev: 0.2 })
    const v = this.voice('noise', p, p.dur); if (!v) return this
    const A = this.sig('noise', 'amp', p.amp, p.at), s = (k: string) => this.sig('noise', k, p[k], p.at), fl = this.env(p), D = p.dur
    const shape: Ctl | undefined = typeof p.env === 'function' ? t => p.env(clamp(t / D)) : { flat: fl, hit: (t: number) => sm(t / 0.002) * Math.exp((-t / D) * 5) * sm((D - t) / (D * 0.3)), swell: (t: number) => clamp(t / D) ** 2.5 * sm((D - t) / 0.012), arc: (t: number) => Math.sin(Math.PI * clamp(t / D)) ** 2 }[p.env as string]
    if (!shape) throw new Error(`a.noise: env must be flat, hit, swell, arc or a function, got "${p.env}"`)
    this.nz(v.n, t => A(t) * shape(t), s('lo'), s('hi'), this.rng('noise', p.at), p.angle === undefined ? undefined : s('angle'))
    return this.commit(v, p)
  }
  /** Deep brown rumble that wanders: the weight of a place. */
  rumble(at?: number | (NoteOpts & { hi?: ASig }), dur?: number, amp?: number, o?: NoteOpts & { hi?: ASig }): this {
    const p = this.args('rumble', ['at', 'dur', 'amp'], [at, dur, amp, o], [...NOTE, 'hi'], { amp: 0.4, hi: 85, attack: 1, release: 1, rev: 0.15 })
    const v = this.voice('rumble', p, p.dur); if (!v) return this
    const r = this.rng('rumble', p.at), A = this.sig('rumble', 'amp', p.amp, p.at), hi = this.sig('rumble', 'hi', p.hi, p.at), e = this.env(p), q = r() * TAU
    this.nz(v.n, t => A(t) * e(t) * (0.75 + 0.25 * Math.sin(TAU * 0.21 * t + q)), () => 24, hi, r)
    this.nz(v.n, t => 0.12 * A(t) * e(t), () => 90, t => hi(t) * 7, r)
    return this.commit(v, p)
  }
  /** Tiny dry impulse, soft-edged. */
  click(at?: number | TickOpts, amp?: number, o?: TickOpts): this { return this.tk('click', at, amp, o, { amp: 0.35, f: 1800, decay: 0.004, angle: 45, rev: 0.12 }) }
  /** Small wooden/metallic tick with air around it: clocks, hats, details. */
  tick(at?: number | TickOpts, amp?: number, o?: TickOpts): this { return this.tk('tick', at, amp, o, { amp: 0.2, f: 5200, decay: 0.022, angle: 45, rev: 0.3 }) }
  private tk(m: string, at: any, amp: any, o: any, d: any) {
    const p = this.args(m, ['at', 'amp'], [at, amp, o], ['f', 'decay', 'angle'], d), dur = p.decay * 8 + 0.004, v = this.voice(m, p, dur); if (!v) return this
    const A = this.sig(m, 'amp', p.amp, p.at)(0), e = (t: number) => A * sm(t / 0.0007) * Math.exp(-t / p.decay)
    this.nz(v.n, t => 0.75 * e(t), () => p.f * 0.5, () => p.f * 2.2, this.rng(m, p.at), () => 0)
    this.osc(0, v.n, t => 0.3 * e(t), () => p.f, 0, 0.3); this.osc(0, v.n, t => 0.2 * e(t), () => p.f * 1.53, 1, 0.3)
    return this.commit(v, { ...p, turn: (p.turn ?? 0) + p.angle })
  }
  /** Slow heavy circle below everything. */
  sub(at?: number | SubOpts, dur?: number, amp?: number, o?: SubOpts): this {
    const p = this.args('sub', ['at', 'dur', 'amp'], [at, dur, amp, o], [...NOTE, 'f', 'body', 's', 'glide'], { amp: 0.6, f: this.root / 2, body: 0.2, s: 1, attack: 0.08, release: 0.3, rev: 0 })
    const v = this.voice('sub', p, p.dur); if (!v) return this
    const A = this.sig('sub', 'amp', p.amp, p.at), e = this.env(p), f = this.pitch('sub', p, p.f), m = 1 / (1 + p.body), ph = f(0) * p.at
    this.osc(0, v.n, t => A(t) * e(t) * m, t => p.s * f(t), (p.s * ph) % 1 * TAU)
    if (p.body) { this.osc(0, v.n, t => A(t) * e(t) * m * p.body * 0.7, t => 2 * p.s * f(t), (2 * p.s * ph) % 1 * TAU); this.osc(0, v.n, t => A(t) * e(t) * m * p.body * 0.3, t => -3 * p.s * f(t), (-3 * p.s * ph) % 1 * TAU) }
    return this.commit(v, p)
  }
  /** Karplus string whose loop is a complex curve: a random knot relaxing into an ellipse. */
  pluck(o: PluckOpts): this {
    const p = this.args('pluck', [], [o], ['f', 'decay', 'bright', 'angle'], { f: this.root * 2, decay: 2.5, bright: 0.5, rev: 0.35 }), v = this.voice('pluck', p, p.decay * 1.1); if (!v) return this
    if (!(p.f >= 20 && p.f <= 6000)) throw new Error(`a.pluck: f must be 20..6000 Hz, got ${p.f}`)
    const r = this.rng('pluck', p.at), A = this.sig('pluck', 'amp', p.amp, p.at)(0), { x, y } = this, b = 0.5 + 0.45 * p.bright, D = SR / p.f - (1 - b), M = Math.floor(D), fr = D - M, g = 10 ** (-3 / (p.f * p.decay)), n = v.n
    const H = Math.min(40, Math.floor(9000 / p.f)), P = Math.min(n, M + 2), save = Array.from({ length: H }, (_, h) => [r() < (h % 2 ? 0.3 : 0.7) ? 1 : -1, r() * TAU, Math.exp((-h * p.f) / (900 + 6000 * p.bright)) / (h + 1) ** 0.9])
    const tot = Math.sqrt(save.reduce((q, s) => q + s[2] ** 2, 0)) * 1.4
    for (const [h, [s, q, a]] of save.entries()) this.osc(0, P, () => (A * a) / tot, () => (s * (h + 1) * SR) / D, q)
    for (let i = P; i < n; i++) {
      const j = i - M, k = 1 - fr
      const x0 = x[j] * k + x[j - 1] * fr, x1 = j > 1 ? x[j - 1] * k + x[j - 2] * fr : x0, y0 = y[j] * k + y[j - 1] * fr, y1 = j > 1 ? y[j - 1] * k + y[j - 2] * fr : y0
      x[i] = g * (b * x0 + (1 - b) * x1); y[i] = g * (b * y0 + (1 - b) * y1)
    }
    if (p.angle !== undefined) for (let i = 0; i < n; i++) y[i] *= 0.08
    for (let i = 0; i < n; i++) { const w = sm(i / 72) * sm((n - i) / 2400); x[i] *= w; y[i] *= w }
    return this.commit(v, { ...p, turn: (p.turn ?? 0) + (p.angle ?? 0) })
  }
  /** Complex FM: exp(i(ωt + index·sin(ratio·ωt))): bells, growls, folded loops. */
  fm(o: FmOpts): this {
    const p = this.args('fm', [], [o], [...NOTE, 'carrier', 'f', 'ratio', 'index', 'bite', 's'], { carrier: o?.f ?? this.root, ratio: 2, index: 2, s: 1, attack: 0.004, release: 0.4, amp: 0.4, rev: 0.3 }), v = this.voice('fm', p, p.dur); if (!v) return this
    const A = this.sig('fm', 'amp', p.amp, p.at), e = this.env(p), f = this.sig('fm', 'carrier', p.carrier, p.at), I = this.sig('fm', 'index', p.index, p.at), { x, y } = this
    let c = (f(0) * p.at) % 1, m = (f(0) * p.ratio * p.at) % 1, g = A(0) * e(0), q = I(0)
    for (let i = 0; i < v.n; i += K) {
      const t = (i + K) / SR, g1 = A(t) * e(t), q1 = I(t) * (p.bite ? Math.exp(-t / p.bite) : 1), d = f(t) / SR, E = Math.min(v.n, i + K)
      for (let j = i; j < E; j++) { const th = p.s * TAU * c + q * Math.sin(TAU * m); x[j] += g * Math.cos(th); y[j] += g * Math.sin(th); c += d; m += d * p.ratio; g += (g1 - g) / (E - j); q += (q1 - q) / (E - j) }
      c %= 1; m %= 1
    }
    return this.commit(v, p)
  }
  /** Tension: opening noise + counter-rotating glissando, cut off exactly at at+dur (put the drop there). */
  riser(o: RiserOpts): this {
    const p = this.args('riser', [], [o], [...NOTE, 'f0', 'f1', 'air'], { amp: 0.45, f0: this.root / 2, f1: this.root * 4, air: 0.6, attack: 0.4, release: 0.025, rev: 0.3 }), v = this.voice('riser', p, p.dur); if (!v) return this
    const A = this.sig('riser', 'amp', p.amp, p.at), e = this.env(p), D = p.dur, u = (t: number) => clamp(t / D), g = (t: number) => A(t) * e(t) * (0.1 + 0.9 * u(t) ** 2.2), f = (t: number) => p.f0 * (p.f1 / p.f0) ** (u(t) ** 1.6)
    this.nz(v.n, t => 1.3 * p.air * g(t), t => 150 + 1400 * u(t) ** 2, t => 500 * 26 ** u(t), this.rng('riser', p.at))
    for (const [k, w] of [[1, 0.5], [-2, 0.3], [4.02, 0.15]]) this.osc(0, v.n, t => (1 - p.air * 0.6) * w * g(t) * (1 - 0.35 * u(t) * (0.5 + 0.5 * Math.sin(TAU * (3 * t + 9 * D * u(t) ** 3 / 3)))), t => k * f(t))
    return this.commit(v, p)
  }
  /** Air passing by: a swell of noise whose brightness and direction move. */
  whoosh(o: WhooshOpts): this {
    const p = this.args('whoosh', [], [o], ['dur', 'apex', 'hi', 'angle'], { dur: 1.2, amp: 0.45, apex: 0.5, hi: 3200, rev: 0.4 }), D = p.dur
    const v = this.voice('whoosh', p, D); if (!v) return this
    const A = this.sig('whoosh', 'amp', p.amp, p.at), pk = clamp(p.apex, 0.02, 0.98), w = (t: number) => { const x = clamp(t / D); return x < pk ? sm(x / pk) ** 1.8 : sm((1 - x) / (1 - pk)) ** 1.6 }, r = this.rng('whoosh', p.at), an = p.angle, dir: Ctl | undefined = an === undefined ? undefined : Array.isArray(an) ? t => an[0] + (an[1] - an[0]) * sm(t / D) : () => an
    this.nz(v.n, t => 0.8 * A(t) * w(t), t => 90 + p.hi * 0.12 * w(t), t => 250 + p.hi * w(t), r, dir)
    this.nz(v.n, t => 0.5 * A(t) * w(t), () => 45, t => 90 + 260 * w(t), r)
    return this.commit(v, p)
  }
  /** Cloud of tiny high grains, each a circle turning either way: glass, dust, stars. */
  shimmer(o: CloudOpts = {}): this {
    const p = this.args('shimmer', [], [o], [...NOTE, 'density', 'f', 'ratios', 'grain'], { density: 24, f: this.root * 8, ratios: [1, 1.5, 2, 3, 4, 5], grain: 0.35, amp: 0.25, attack: 1, release: 1.5, rev: 0.8 }), v = this.voice('shimmer', p, p.dur); if (!v) return this
    const A = this.sig('shimmer', 'amp', p.amp, p.at), e = this.env(p), r = this.rng('shimmer', p.at), c = Math.min(20000, Math.round(p.density * p.dur))
    for (let i = 0; i < c; i++) {
      const t0 = ((i + r()) / c) * p.dur, d = p.grain * (0.5 + r()), f = p.f * p.ratios[Math.floor(r() * p.ratios.length)] * 2 ** (((r() - 0.5) * 14) / 1200), s = r() < 0.5 ? 1 : -1, g = (A(t0) * e(t0) * (0.3 + 0.7 * r() ** 2) * Math.min(1, (900 / f) ** 0.35)) / Math.max(1, Math.sqrt(p.density * p.grain) * 0.6), i0 = Math.round(t0 * SR), q = r() * TAU
      if (f < 17000) this.osc(i0, Math.min(v.n, i0 + Math.round(d * SR)), t => { const u = t / d; return u >= 1 ? 0 : g * sm(u * 5) * (1 - u) ** 2 }, () => s * f, q)
    }
    return this.commit(v, p)
  }
  /** Rain: droplets with a tiny upward chirp, each falling from its own direction, over a soft hiss. */
  rain(o: RainOpts = {}): this {
    const p = this.args('rain', [], [o], [...NOTE, 'density', 'hiss', 'lo', 'hi', 'drops'], { density: 60, hiss: 0.35, lo: 900, hi: 7000, amp: 0.25, attack: 1, release: 1, rev: 0.35 }), v = this.voice('rain', p, p.dur); if (!v) return this
    const A = this.sig('rain', 'amp', p.amp, p.at), e = this.env(p), r = this.rng('rain', p.at), c = Math.min(40000, Math.round(p.density * p.dur)), { x, y } = this
    for (let i = 0; i < c; i++) {
      const t0 = ((i + r()) / c) * p.dur, f = p.lo * (p.hi / p.lo) ** r(), tau = 0.004 + 0.03 * r() ** 3 * Math.min(1, 2500 / f), g = 0.7 * A(t0) * e(t0) * (0.08 + 0.92 * r() ** 5), i0 = Math.round(t0 * SR), n = Math.min(v.n - i0, Math.round(tau * 7 * SR)), an = r() * TAU, cx = Math.cos(an), cy = Math.sin(an), up = 0.25 + 0.5 * r()
      if (p.drops && i % Math.ceil(c / 400) === 0) this.events.push({ name: 'drop', t: p.at + t0, f, angle: an / DEG, amp: g })
      // rotor with a second rotor on its speed: a chirp without trigonometry
      const d = (TAU * f) / SR, dd = (d * up) / (tau * 7 * SR), ec = Math.cos(dd), es = Math.sin(dd), k = Math.exp(-1 / (tau * SR))
      let u = 1, s = 0, dc = Math.cos(d), ds = Math.sin(d), w = g
      for (let j = 0, i = i0; j < n; j++, i++) { const q = w * s * (j < 30 ? j / 30 : 1); x[i] += q * cx; y[i] += q * cy; w *= k; const u1 = u * dc - s * ds; s = u * ds + s * dc; u = u1; const d1 = dc * ec - ds * es; ds = dc * es + ds * ec; dc = d1 }
    }
    if (p.hiss) { this.nz(v.n, t => p.hiss * 0.5 * A(t) * e(t), () => 1800, () => 9000, r); this.nz(v.n, t => p.hiss * 0.35 * A(t) * e(t), () => 180, () => 900, r) }
    return this.commit(v, p)
  }
  private table(src: ShapeSrc, fit: boolean | undefined, soft: number): [Float64Array, Float64Array] {
    const N = 2048, x = new Float64Array(N), y = new Float64Array(N)
    if (typeof src === 'function') for (let i = 0; i < N; i++) { const q = src(i / N); x[i] = q[0]; y[i] = q[1] }
    else {
      const st = (Array.isArray((src as any)[0]?.[0]) ? src : [src]) as number[][][], seg: number[][] = []
      for (const s of st) { if (s.length < 2) throw new Error('a.shape: a stroke needs at least 2 points'); for (let i = 1; i < s.length; i++) seg.push([...s[i - 1], ...s[i]]); if (st.length === 1) seg.push([...s[s.length - 1], ...s[0]]) }
      const len = seg.map(s => Math.hypot(s[2] - s[0], s[3] - s[1])), tot = len.reduce((a, b) => a + b, 0)
      for (let i = 0, k = 0, acc = 0; i < N; i++) { const d = (i / N) * tot; while (k < seg.length - 1 && acc + len[k] <= d) acc += len[k++]; const u = len[k] ? (d - acc) / len[k] : 0, s = seg[k]; x[i] = s[0] + (s[2] - s[0]) * u; y[i] = s[1] + (s[3] - s[1]) * u }
    }
    for (let i = 0; i < N; i++) if (!Number.isFinite(x[i] + y[i])) throw new Error('a.shape: the curve has non-finite points; expected [x, y] numbers')
    if (fit ?? typeof src !== 'function') {
      let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity, m = 1e-9
      for (let i = 0; i < N; i++) { a = Math.min(a, x[i]); b = Math.max(b, x[i]); c = Math.min(c, y[i]); d = Math.max(d, y[i]) }
      for (let i = 0; i < N; i++) { x[i] -= (a + b) / 2; y[i] -= (c + d) / 2; m = Math.max(m, Math.hypot(x[i], y[i])) }
      for (let i = 0; i < N; i++) { x[i] /= m; y[i] /= m }
    }
    const F = fftOf(N), cut = 700 * (1 - clamp(soft)) ** 3 + 6; F.run(x, y)
    for (let i = 0; i < N; i++) { const k = Math.min(i, N - i), g = Math.exp(-((k / cut) ** 2)); x[i] *= g; y[i] *= g }
    F.inverse(x, y); return [x, y]
  }
  /** Any closed curve as an oscillator: the scope draws it, the ear hears its harmonics. Low f (40–110) draws best. */
  shape(src: ShapeSrc, o: ShapeOpts = {}): this {
    const p = this.args('shape', [], [o], [...NOTE, 'f', 'spin', 'to', 'morph', 'soft', 'fit'], { f: this.root / 2, spin: 0, soft: 0.15, attack: 0.05, release: 0.1, rev: 0.04 }), { to, ...ev } = p, v = this.voice('shape', ev, p.dur); if (!v) return this
    const A = this.sig('shape', 'amp', p.amp, p.at), e = this.env(p), f = this.sig('shape', 'f', p.f, p.at), [ax, ay] = this.table(src, p.fit, p.soft), tb = to && this.table(to, p.fit, p.soft), mo = tb ? this.sig('shape', 'morph', p.morph ?? ((t: number) => (t - p.at) / p.dur), p.at) : () => 0, { x, y } = this
    let ph = (((f(0) * p.at) % 1) + 1) % 1, g = A(0) * e(0), th = 0
    for (let i = 0; i < v.n; i += K) {
      const t = (i + K) / SR, g1 = A(t) * e(t), d = f(t) / SR, E = Math.min(v.n, i + K), c = Math.cos(th), s = Math.sin(th), k = clamp(mo(i / SR))
      for (let j = i; j < E; j++) {
        const u = ph * 2048, a = Math.floor(u) & 2047, b = (a + 1) & 2047, w = u - Math.floor(u)
        let px = ax[a] + (ax[b] - ax[a]) * w, py = ay[a] + (ay[b] - ay[a]) * w
        if (tb) { px += (tb[0][a] + (tb[0][b] - tb[0][a]) * w - px) * k; py += (tb[1][a] + (tb[1][b] - tb[1][a]) * w - py) * k }
        x[j] += g * (px * c - py * s); y[j] += g * (px * s + py * c); ph += d; if (ph >= 1) ph -= Math.floor(ph); else if (ph < 0) ph -= Math.floor(ph); g += (g1 - g) / (E - j)
      }
      th += (TAU * p.spin * K) / SR
    }
    return this.commit(v, p)
  }
  /** Raw signal: fn(secondsSinceAt, sceneSeconds) => [L, R]. */
  fn(f: (t: number, T: number) => XY, o: NoteOpts = {}): this {
    const p = this.args('fn', [], [o], NOTE, { amp: 1, attack: 0.005, release: 0.02, rev: 0 }), v = this.voice('fn', p, p.dur); if (!v) return this
    const A = this.sig('fn', 'amp', p.amp, p.at), e = this.env(p); let g = 0
    for (let i = 0; i < v.n; i++) { if (i % K === 0) g = A(i / SR) * e(i / SR); const q = f(i / SR, p.at + i / SR); this.x[i] = q[0] * g; this.y[i] = q[1] * g }
    const bad = this.x.subarray(0, v.n).findIndex((q, i) => !Number.isFinite(q + this.y[i])); if (bad >= 0) throw new Error(`a.fn: non-finite sample at t=${(bad / SR).toFixed(4)}; return [L, R] numbers`)
    return this.commit(v, p)
  }

  // ── bus ─────────────────────────────────────────────────────────────────────────────────────────────────
  private bus<T extends object>(m: string, o: T, keys: string[]) { for (const k in o) { if (!keys.includes(k)) throw new Error(`a.${m}: unknown option "${k}". Options: ${keys.join(', ')}`); if (typeof o[k] === 'number' && !Number.isFinite(o[k])) throw new Error(`a.${m}: ${k} is ${o[k]}`) } return o }
  /** The room (on by default; `false` = dry). Voices enter it through their `rev` send. */
  reverb(o: ReverbOpts | false = {}) { this.rv = o === false ? null : this.bus('reverb', o, ['mix', 'decay', 'size', 'damp', 'predelay', 'lo']); return this }
  /** Echoes for voices with a `dly` send; every repeat turns the image. */
  delay(o: DelayOpts = {}) { this.dl = this.bus('delay', o, ['time', 'feedback', 'mix', 'damp', 'turn']); return this }
  /** Everything but the kicks dips on each kick (or on events named `by`). */
  duck(o: { amount?: number; release?: number; by?: string } | number = {}) { this.dk = { amount: 0.6, release: 0.3, by: 'kick', ...(typeof o === 'number' ? { amount: o } : this.bus('duck', o, ['amount', 'release', 'by'])) }; return this }
  /** Master level: number or signal of time. Calls multiply. A constant only matters with `master({normalise:false})`. */
  gain(g: ASig) { this.sig('gain', 'gain', g, 0); this.gains.push(g); return this }
  /** Hard silence: z = 0 for everything, tails included. Event 'mute'. */
  mute(at: number, dur: number) { if (!(dur > 0) || !Number.isFinite(at)) throw new Error('a.mute(at, dur): seconds, dur > 0'); this.mutes.push([at, dur]); this.events.push({ name: 'mute', t: at, dur }); return this }
  /** Tape stop: the whole mix slows to a halt over dur, then silence until the next sounding event starts. Event 'stop'. */
  stop(at: number, dur = 0.6) { if (!(dur > 0) || !Number.isFinite(at)) throw new Error('a.stop(at, dur): seconds, dur > 0'); this.stops.push([at, dur]); this.events.push({ name: 'stop', t: at, dur }); return this }
  /** Final stage options. */
  master(o: MasterOpts) { this.ms = { ...this.ms, ...this.bus('master', o, ['normalise', 'peak', 'drive', 'fade']) }; return this }

  /** @internal mix everything down */
  render(): { L: Float32Array; R: Float32Array; events: AudioEvent[] } {
    const { N, L, R, kL, kR, vL, vR } = this
    if (this.dL) echo(this.dL, this.dR!, L, R, vL, vR, { time: this.beat(0.75), ...this.dl })
    if (this.rv) reverb(vL, vR, L, R, this.rv)
    if (this.dk) {
      const { amount, release, by } = this.dk, g = new Float32Array(N).fill(1), n = Math.round(release * SR)
      for (const e of this.events) if (e.name === by) { const i0 = Math.round((e.t - 0.004) * SR), a = amount * Math.min(1, e.amp ?? 1); for (let j = Math.max(0, -i0); j < n && i0 + j < N; j++) g[i0 + j] = Math.min(g[i0 + j], 1 - a * sm(j / 190) * (1 - sm(j / n))) }
      for (let i = 0; i < N; i++) { L[i] *= g[i]; R[i] *= g[i] }
    }
    for (let i = 0; i < N; i++) { L[i] += kL[i]; R[i] += kR[i] }
    const k = Math.exp((-TAU * 1.5) / SR); let a = 0, b = 0, p = 0, q = 0 // DC blocker, 1.5 Hz: low enough not to skew figures
    for (let i = 0; i < N; i++) { const x = L[i], y = R[i]; a = x - p + k * a; b = y - q + k * b; p = x; q = y; L[i] = a; R[i] = b }
    for (const [at, dur] of this.stops) {
      const i0 = Math.max(0, Math.round(at * SR)), n = Math.min(N - i0, Math.round(dur * SR)); if (n <= 0) continue
      let next = this.dur; for (const e of this.events) if (!this.marks.has(e) && e.t >= at + dur - 1e-3) next = Math.min(next, e.t)
      const z = Math.min(N, Math.round(next * SR) - 96); if (z > i0 + n) { L.fill(0, i0 + n, z); R.fill(0, i0 + n, z) }
      const x = L.slice(i0, i0 + n + 2), y = R.slice(i0, i0 + n + 2)
      for (let j = 0; j < n; j++) { const u = j / SR / dur, s = (u - (u * u) / 2) * dur * SR, m = Math.floor(s), w = s - m, g = 1 - sm((u - 0.7) / 0.3); L[i0 + j] = g * ((x[m] ?? 0) * (1 - w) + (x[m + 1] ?? 0) * w); R[i0 + j] = g * ((y[m] ?? 0) * (1 - w) + (y[m + 1] ?? 0) * w) }
    }
    for (const s of this.gains) { let g0 = typeof s === 'number' ? s : s(0); for (let i = 0; i < N; i += 64) { const g1 = typeof s === 'number' ? s : s((i + 64) / SR); for (let j = i, e = Math.min(N, i + 64); j < e; j++) { const g = g0 + ((g1 - g0) * (j - i)) / 64; L[j] *= g; R[j] *= g } g0 = g1 } }
    for (const [at, dur] of this.mutes) { const i0 = Math.round(at * SR), i1 = Math.round((at + dur) * SR), f = 96; for (let i = Math.max(0, i0 - f); i < Math.min(N, i1 + f); i++) { const g = i < i0 ? (i0 - i) / f : i > i1 ? (i - i1) / f : 0; L[i] *= g; R[i] *= g } }
    finish(L, R, this.ms)
    return { L, R, events: this.events.filter(e => e.t < this.dur).sort((x, y) => x.t - y.t) }
  }
}
export type Score = ScoreImpl

/** Normalise to the loud parts, then a transparent look-ahead limiter on |z| (same gain on L and R: figures keep their shape), then a short end fade. */
export function finish(L: Float32Array, R: Float32Array, o: MasterOpts = {}) {
  const N = L.length, B = 32, nb = Math.ceil(N / B), pk = new Float32Array(nb), top = o.peak ?? 0.9
  for (let b = 0; b < nb; b++) { let m = 0; for (let i = b * B, e = Math.min(N, i + B); i < e; i++) m = Math.max(m, L[i] * L[i] + R[i] * R[i]); pk[b] = Math.sqrt(m) }
  let k = 10 ** ((o.drive ?? 0) / 20)
  if (o.normalise !== false) { const s = pk.filter(x => x > 1e-4).sort(); if (s.length) k *= Math.min(30, top / Math.min(s[s.length - 1], s[Math.floor(s.length * 0.995)] * 1.12)) }
  const g = new Float32Array(nb + 1).fill(1)
  for (let b = 0; b < nb; b++) { const q = Math.min(1, top / Math.max(1e-9, pk[b] * k)); g[b] = Math.min(g[b], q); g[b + 1] = Math.min(g[b + 1], q) }
  for (let b = 1; b <= nb; b++) g[b] = Math.min(g[b], g[b - 1] + (1 - g[b - 1]) * 0.012) // release ≈ 55 ms
  for (let b = nb - 1; b >= 0; b--) g[b] = Math.min(g[b], g[b + 1] + (1 - g[b + 1]) * 0.35) // look-ahead ≈ 1.5 ms
  const nf = Math.min(N, Math.round((o.fade ?? 0.02) * SR))
  for (let b = 0; b < nb; b++) for (let i = b * B, e = Math.min(N, i + B), j = 0; i < e; i++, j++) { const q = k * (g[b] + ((g[b + 1] - g[b]) * j) / B) * (N - i <= nf ? (N - 1 - i) / nf : 1); L[i] *= q; R[i] *= q }
}

/** 8-line feedback delay network over complex samples. Feedback is a unitary mix with per-line rotations: tails are wide yet each partial keeps its sense of rotation. */
function reverb(iL: Float32Array, iR: Float32Array, L: Float32Array, R: Float32Array, o: ReverbOpts) {
  const N = L.length, mix = o.mix ?? 0.6, size = clamp(o.size ?? 1, 0.1, 4), dec = Math.max(0.1, o.decay ?? 2.6), M = 1 << 15, Q = M - 1, J = 8
  if (!mix || !iL.some(x => x !== 0)) return
  const len = [1423, 1669, 1931, 2237, 2593, 2939, 3361, 3821].map(x => Math.min(M - 64, x * size)), g = len.map(l => 10 ** ((-3 * l) / (dec * SR))), rc = g.map((x, j) => x * Math.cos(0.6 + j * 2.4)), rs = g.map((x, j) => x * Math.sin(0.6 + j * 2.4))
  const oc = len.map((_, j) => Math.cos(j * 2.399)), os = len.map((_, j) => Math.sin(j * 2.399)), bx = new Float32Array(M * J), by = new Float32Array(M * J), lx = new Float64Array(J), ly = new Float64Array(J), rx = new Float64Array(J), ry = new Float64Array(J), rd = Float64Array.from(len), dd = new Float64Array(J)
  const dmp = clamp(0.12 + 0.75 * (o.damp ?? 0.45), 0, 0.95), ag = g.reduce((a, b) => a + b * b, 0) / J, norm = 0.9 * mix * Math.sqrt(1 - ag * (1 - dmp * 0.5)) * 2.4, hp = 1 - Math.exp((-TAU * (o.lo ?? 110)) / SR), pre = Math.round((o.predelay ?? 0.018) * SR)
  // input diffusion: complex allpasses
  const al = [211, 337, 547, 797].map(x => Math.round(x * Math.sqrt(size))), ax = al.map(l => new Float32Array(l)), ay = al.map(l => new Float32Array(l)), ai = [0, 0, 0, 0]
  let hx = 0, hy = 0, w = 0
  for (let i = 0; i < N; i++) {
    if (i % 256 === 0) for (let j = 0; j < J; j++) dd[j] = (len[j] + 7 * Math.sin((TAU * (0.11 + 0.043 * j) * (i + 256)) / SR + j) - rd[j]) / 256
    let x = i >= pre ? iL[i - pre] : 0, y = i >= pre ? iR[i - pre] : 0
    hx += (x - hx) * hp + 1e-20; hy += (y - hy) * hp + 1e-20; x -= hx; y -= hy
    for (let a = 0; a < 4; a++) { const p = ai[a], X = ax[a], Y = ay[a], u = X[p], v = Y[p], nx = x - 0.62 * u, ny = y - 0.62 * v; X[p] = nx; Y[p] = ny; x = u + 0.62 * nx; y = v + 0.62 * ny; ai[a] = p + 1 === X.length ? 0 : p + 1 }
    let sx = 0, sy = 0, ox = 0, oy = 0
    for (let j = 0; j < J; j++) {
      const d = (rd[j] += dd[j]), m = d | 0, f = d - m, p = ((w - m) & Q) + j * M, q = ((w - m - 1) & Q) + j * M
      const u = bx[p] + (bx[q] - bx[p]) * f, v = by[p] + (by[q] - by[p]) * f
      lx[j] += (u - lx[j]) * (1 - dmp); ly[j] += (v - ly[j]) * (1 - dmp)
      const a = lx[j], b = ly[j]; ox += a * oc[j] - b * os[j]; oy += a * os[j] + b * oc[j]
      const c = a * rc[j] - b * rs[j], e = a * rs[j] + b * rc[j]; rx[j] = c; ry[j] = e; sx += c; sy += e
    }
    sx *= 0.25; sy *= 0.25
    for (let j = 0; j < J; j++) { bx[w + j * M] = rx[j] - sx + x * 0.354; by[w + j * M] = ry[j] - sy + y * 0.354 }
    w = (w + 1) & Q; L[i] += ox * norm; R[i] += oy * norm
  }
}
/** feedback echo that turns the image at each repeat; also feeds a little of itself to the reverb */
function echo(iL: Float32Array, iR: Float32Array, L: Float32Array, R: Float32Array, vL: Float32Array, vR: Float32Array, o: DelayOpts) {
  const N = L.length, D = Math.max(16, Math.round(o.time! * SR)), fb = clamp(o.feedback ?? 0.45, 0, 0.97), mix = o.mix ?? 0.6, th = (o.turn ?? 90) * DEG, c = Math.cos(th), s = Math.sin(th), k = 1 - 0.85 * clamp(o.damp ?? 0.35), x = new Float32Array(N), y = new Float32Array(N)
  let a = 0, b = 0
  for (let i = D; i < N; i++) { const u = iL[i - D] + fb * x[i - D], v = iR[i - D] + fb * y[i - D]; a += (u * c - v * s - a) * k; b += (u * s + v * c - b) * k; x[i] = a; y[i] = b; L[i] += mix * a; R[i] += mix * b; vL[i] += 0.2 * mix * a; vR[i] += 0.2 * mix * b }
}
