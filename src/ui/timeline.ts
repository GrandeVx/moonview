// The transport drawn as an instrument: ruler, sound, events, params — all on one time axis.
import type { Frame } from 'moonview'
import type { Player } from './player.ts'
import { drag, h } from './dom.ts'

const L = 88, R = 88, RULER = 24, LANE = 22, MAXLANES = 8
interface Lane { name: string; v: Float32Array; lo: number; hi: number; pick: (P: any) => number }

export class Timeline {
  el: HTMLElement; private c: HTMLCanvasElement; private g: CanvasRenderingContext2D; private p: Player
  private lit = document.createElement('canvas'); private dim = document.createElement('canvas')
  private lanes: Lane[] = []; private vals: number[] = []; private w = 0; private h = 0; private dpr = 1; private hover: number | null = null; private job = 0
  showParams = true
  /** a silent film has no sound rows */
  private get WAVE() { const a = this.p.r?.audio; return a && !a.silent ? 44 : 0 }
  private get EV() { return this.p.r?.audio.events.length ? 18 : 0 }
  constructor(p: Player) {
    this.p = p; this.c = h('canvas.scrub', { tabIndex: -1 }); this.g = this.c.getContext('2d')!; this.el = h('div.timeline', null, this.c)
    new ResizeObserver(() => this.layout()).observe(this.el)
    drag(this.c, e => {
      const [a, b] = p.inOut, x = e.offsetX, y = e.offsetY, near = (t: number) => Math.abs(this.x(t) - x) < 6
      const set = (f: (t: number) => void) => { f(this.t(x)); return (e: PointerEvent) => f(this.t(e.offsetX)) }
      if (e.shiftKey) { const t0 = this.t(x); return e => { const t = this.t(e.offsetX); p.setRange([Math.min(t0, t), Math.max(t0, t)]); this.statics() } }
      if (y < RULER && near(a)) return set(t => { p.setRange([Math.min(t, b - 0.1), b]); this.statics() })
      if (y < RULER && near(b)) return set(t => { p.setRange([a, Math.max(t, a + 0.1)]); this.statics() })
      const was = p.playing; if (was) p.pause()
      this.resume = was; return set(t => p.seek(t))
    }, () => { if (this.resume) void p.play(); this.resume = false })
    this.c.onpointermove = e => { const [a, b] = p.inOut; this.hover = this.t(e.offsetX); this.c.style.cursor = e.offsetY < RULER && (Math.abs(this.x(a) - e.offsetX) < 6 || Math.abs(this.x(b) - e.offsetX) < 6) ? 'ew-resize' : 'default'; this.draw() }
    this.c.onpointerleave = () => { this.hover = null; this.draw() }
  }
  private resume = false
  private x(t: number) { return L + (this.w - L - R) * t / this.p.duration }
  private t(x: number) { return Math.max(0, Math.min(1, (x - L) / (this.w - L - R))) * this.p.duration }

  /** a scene came in: evaluate its numeric params over the whole film, a few at a time */
  async load() {
    const r = this.p.r as any, id = ++this.job; if (!r) return
    const N = 320, first: Frame | null = typeof r.at === 'function' ? r.at(0) : null, lanes: Lane[] = []
    if (first) for (const k in first.P) {
      const v = first.P[k]; if (typeof v !== 'number') continue
      if (lanes.length < MAXLANES) lanes.push({ name: k, v: new Float32Array(N), lo: 1e9, hi: -1e9, pick: P => P[k] })
    }
    this.lanes = lanes; this.vals = lanes.map(l => (first ? l.pick(first.P) : 0)); this.layout()
    if (!lanes.length) return
    try {
      for (let i = 0; i < N; i++) {
        if (i % 24 === 23) { await new Promise(ok => setTimeout(ok)); if (id !== this.job || r !== this.p.r && !this.p.r) return }
        const f = r.at(r.duration * i / (N - 1)); for (const l of lanes) { const v = Number(l.pick(f.P)); l.v[i] = v; l.lo = Math.min(l.lo, v); l.hi = Math.max(l.hi, v) }
      }
    } catch { return }
    if (id === this.job) this.statics()
  }
  values(f: Frame) { this.vals = this.lanes.map(l => { try { return Number(l.pick(f.P)) } catch { return 0 } }); this.draw() }

  layout() {
    const { WAVE, EV } = this, n = this.showParams ? this.lanes.length : 0, hgt = RULER + WAVE + EV + (n ? n * LANE + 6 : 0) + 10
    this.el.style.height = `${hgt}px`
    const w = this.el.clientWidth; if (!w) return
    this.dpr = devicePixelRatio || 1; this.w = w; this.h = hgt
    for (const c of [this.c, this.lit, this.dim]) { c.width = Math.round(w * this.dpr); c.height = Math.round(hgt * this.dpr) }
    this.statics()
  }
  /** everything that does not move, twice: heard and still to come */
  statics() {
    if (!this.w) return
    const { p, w, WAVE, EV } = this, dur = p.duration, a = p.r?.audio, y0 = RULER, mid = y0 + WAVE / 2, W = w - L - R
    for (const [cv, on] of [[this.dim, false], [this.lit, true]] as const) {
      const g = cv.getContext('2d')!; g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, w, this.h); g.font = '11px "Moon Mono"'; g.textBaseline = 'alphabetic'
      const px = (x: number) => Math.round(x * this.dpr) / this.dpr, one = 1
      // ruler
      const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300], step = steps.find(s => W * s / dur > 74) ?? 600, sub = step / (step === 0.25 || step === 1 ? 4 : 5)
      for (let i = 0; i * sub <= dur + 1e-6; i++) {
        const big = Math.abs(i * sub / step - Math.round(i * sub / step)) < 1e-6, x = px(this.x(i * sub)); g.fillStyle = big ? (on ? '#8a8a8a' : '#4a4a4a') : on ? '#4a4a4a' : '#242424'; g.fillRect(x, big ? y0 - 8 : y0 - 5, one, big ? 6 : 3)
        if (big) { g.fillStyle = on ? '#747474' : '#4a4a4a'; const s = i * sub; g.fillText(s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : String(+s.toFixed(2)), x + 4, y0 - 5) }
      }
      for (const c of [...(p.def?.cuts ?? []), ...((p.r?.def.timeline ?? []) as { start: number }[]).slice(1).map(s => s.start)]) { g.fillStyle = on ? '#666' : '#333'; g.fillRect(px(this.x(c)), y0 - 8, one, WAVE + EV + 8) }
      // sound
      g.fillStyle = on ? '#d8d8d8' : '#484848'
      if (a && !a.silent && a.L.length > 2) {
        const cols = Math.floor(W), per = a.sr * dur / cols; let peak = 0.05
        if (!this.wave || this.wave.track !== a || this.wave.cols !== cols) {
          const m = new Float32Array(cols * 2)
          for (let i = 0; i < cols; i++) { let lo = 0, hi = 0; const e = Math.min(a.L.length, (i + 1) * per), s = Math.max(1, Math.floor(per / 160)); for (let j = Math.floor(i * per); j < e; j += s) { const v = (a.L[j] + a.R[j]) / 2; if (v < lo) lo = v; if (v > hi) hi = v } m[i * 2] = lo; m[i * 2 + 1] = hi }
          this.wave = { track: a, cols, m }
        }
        const m = this.wave.m; for (const v of m) peak = Math.max(peak, Math.abs(v))
        for (let i = 0; i < cols; i++) { const lo = m[i * 2] / peak * WAVE * 0.46, hi = m[i * 2 + 1] / peak * WAVE * 0.46; g.fillRect(L + i, mid - hi, 1, Math.max(0.6, hi - lo)) }
      }
      // events
      const ey = y0 + WAVE; let last = -1e9
      for (const e of a?.events ?? []) { const x = px(this.x(e.t)); if (e.t > dur || x - last < 1.5) continue; last = x; g.fillStyle = on ? '#9c9c9c' : '#3a3a3a'; g.fillRect(x, ey + 4, one, 8) }
      // params
      if (this.showParams) this.lanes.forEach((l, k) => {
        const y = ey + EV + 5 + k * LANE, hh = LANE - 8, flat = !(l.hi - l.lo > 1e-6)
        g.strokeStyle = on ? '#b0b0b0' : '#3f3f3f'; g.lineWidth = 1; g.beginPath()
        const n = l.v.length; if (l.hi < l.lo) return
        for (let i = 0; i < n; i++) { const x = L + W * i / (n - 1), v = flat ? 0.5 : (l.v[i] - l.lo) / (l.hi - l.lo); i ? g.lineTo(x, y + hh * (1 - v)) : g.moveTo(x, y + hh * (1 - v)) }
        g.stroke()
      })
    }
    this.draw()
  }
  private wave?: { track: any; cols: number; m: Float32Array }

  draw() {
    const { g, p, w, h: hh, WAVE, EV } = this; if (!w) return
    const d = this.dpr, x = this.x(p.t), [a, b] = p.inOut, xa = this.x(a), xb = this.x(b)
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.c.width, this.c.height)
    const cut = Math.round(x * d); g.drawImage(this.dim, 0, 0)
    if (cut > 0) { g.clearRect(0, 0, cut, this.c.height); g.drawImage(this.lit, 0, 0, cut, this.c.height, 0, 0, cut, this.c.height) }
    g.setTransform(d, 0, 0, d, 0, 0); g.font = '12px "Moon Mono"'; g.textBaseline = 'alphabetic'
    if (p.range) {
      g.fillStyle = 'rgba(0,0,0,.66)'; g.fillRect(L - 1, 0, xa - L + 1, hh); g.fillRect(xb, 0, w - R - xb + 1, hh)
      g.fillStyle = '#8a8a8a'; g.fillRect(Math.round(xa), 6, 1, hh - 14); g.fillRect(Math.round(xb), 6, 1, hh - 14); g.fillRect(Math.round(xa), 6, 6, 1); g.fillRect(Math.round(xb) - 5, 6, 6, 1)
    }
    const right = (s: string, y: number, c: string) => { g.fillStyle = c; g.textAlign = 'right'; g.fillText(s, w - 16, y); g.textAlign = 'left' }
    const left = (s: string, y: number, c: string) => { g.fillStyle = c; g.fillText(s, 16, y) }
    const au = p.r?.audio, wy = RULER + WAVE / 2 + 4
    if (au && WAVE) { left('sound', wy, '#6a6a6a'); const i = Math.floor(p.t * au.sr); let s = 0; for (let k = 0; k < 1024; k++) { const v = au.L[i + k] ?? 0; s += v * v } right(`${Math.max(-99, 10 * Math.log10(s / 1024 + 1e-10)).toFixed(0)} dB`, wy, '#747474') }
    if (au?.events.length) { left('events', RULER + WAVE + 12, '#6a6a6a'); let e: any; for (const q of au.events) { if (q.t > p.t + 1e-3) break; if (q.name !== 'beat' || !e) e = q } if (e) right(String(e.name).slice(0, 10), RULER + WAVE + 12, p.t - e.t < 0.12 ? '#fff' : '#747474') }
    if (this.showParams) this.lanes.forEach((l, k) => { const y = RULER + WAVE + EV + 5 + k * LANE + LANE - 7; left(l.name.length > 9 ? l.name.slice(0, 8) + '…' : l.name, y, '#747474'); const v = this.vals[k]; right(Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(3), y, '#c4c4c4') })
    if (this.hover !== null) { const hx = Math.round(this.x(this.hover)); g.fillStyle = '#333'; g.fillRect(hx, RULER - 8, 1, hh - RULER); const s = this.hover.toFixed(2), m = g.measureText(s).width; g.fillStyle = '#000'; g.fillRect(hx + 4, 1, m + 6, 13); g.fillStyle = '#9c9c9c'; g.fillText(s, Math.min(hx + 6, w - R - m), 12) }
    g.fillStyle = '#fff'; g.fillRect(Math.round(x * d) / d, 4, 1, hh - 12)
    g.beginPath(); g.moveTo(x - 3.5, 4); g.lineTo(x + 4.5, 4); g.lineTo(x + 0.5, 9); g.fill()
  }
}
