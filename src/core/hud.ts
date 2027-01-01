// The instrument layer: tiny monospaced type, 1px hairlines, inverted chips. Everything is a pure function of the frame.
// Coordinates are design px (short side of the frame = 1080). `y` of any text is its baseline.
import type { Frame } from './types.ts'
import type { AudioEvent } from './audio/types.ts'
import { FEATS, STRIDE, BANDS } from './audio/index.ts'
import { clamp, lerp, smooth, easing } from './signal.ts'
import { parse, type Row, type TokKind } from './hud/source.ts'
import { sample, range, activity, envelope, eventsOf, eventText, after, stack, scatter, once, fix, type Curve } from './hud/data.ts'
import { stageOf, kindOf, solve, auto, type Rect, type SplitKind } from './hud/layout.ts'
import { math, plot, type MathOpts, type PlotOpts } from './hud/math.ts'
import type { Blob } from './blobs.ts'
import * as presets from './hud/presets.ts'
export { split, type Rect, type SplitKind } from './hud/layout.ts'
export type { Curve } from './hud/data.ts'
export type { InstrumentOpts, MinimalOpts, CodeBelowOpts } from './hud/presets.ts'

export type Pt = [number, number] | number[]
/** the only three opacities: primary, secondary, tertiary */
export const TONE = { hi: 1, mid: 0.56, lo: 0.3 }

export interface TextOpts {
  /** design px. Default 24 */ size?: number
  /** default 1. Prefer 1, 0.56, 0.3 (`TONE`) */ alpha?: number
  align?: CanvasTextAlign
  /** 300 | 400 | 500 | 600 */ weight?: number
  /** background-coloured outline that keeps text readable over a bright picture, 0..1 */ halo?: number
}
export interface LinesOpts extends TextOpts { /** line pitch in design px. Default size × 1.4 */ lead?: number }
export interface TypeOpts extends TextOpts {
  /** second at which typing starts. Default 0 */ from?: number
  /** characters per second. Default 28 */ cps?: number
  /** second at which the text starts deleting itself */ until?: number
  /** block cursor: true while typing, 'keep' = keeps blinking after. Default true */ cursor?: boolean | 'keep'
}
export interface CodeOpts {
  /** default: the scene's own source file, without imports, blank lines and the hud itself */ source?: string
  /** 'js' (also right for WGSL) | 'py' | 'text' */ lang?: string
  /** 'time': reads through the source over the scene (or follows marks) · number/function: source line kept at reading height · 'none' */ scroll?: 'time' | 'none' | number | ((f: Frame) => number)
  /** reading speed limit for 'time', rows per second. Default 2.5 */ speed?: number
  /** lines shown as inverted chips: line numbers, substrings/regexes, or a function returning 0..1. Default: lines naming an audio event light up when it fires */
  highlight?: (number | string | RegExp)[] | ((line: string, n: number, f: Frame) => number | boolean)
  /** code tokens replaced by a chip with their current value. Default: every `P.name`. false = off */ live?: Record<string, number | string | number[]> | false
  /** triggers: at second t, scroll to and highlight a line. Same as writing `//@ 2.5` in the source */ marks?: { t: number; line?: number; match?: string | RegExp }[]
  /** design px. Default 24 */ size?: number
  /** Default size × 1.4 */ lead?: number
  /** line numbers. Default true */ numbers?: boolean
  /** rows over which the top and bottom edges dissolve. Default 2 */ fade?: number
  /** opacity of everything, or per line: active rows bright, others dim */ active?: number | ((line: string, n: number, f: Frame) => boolean)
  /** thin vertical guides at indentation levels. Default true */ guides?: boolean
  /** the bottom N rows type themselves in as they scroll into view, with a block cursor */ typing?: number
  /** keep imports, blank lines and hud code */ whole?: boolean
  /** cut long lines with a block cursor instead of folding them */ clip?: boolean
  /** first and last lines join endlessly (short sources) */ loop?: boolean
}
export interface CodeRow { n: number; text: string; /** folded continuation */ cont: boolean; /** left of number, start and end of text */ x: number; x0: number; x1: number; /** vertical middle */ y: number; alpha: number; lit: number; /** shows a current value */ live: boolean; /** rank among the live lines of the document, stable while scrolling; -1 if not one */ rank: number }
export interface CodeView {
  rows: CodeRow[]; rect: Rect
  /** right end of a visible line (number, substring or regex) → [x, y], or null */ at(line: number | string | RegExp): [number, number] | null
  /** left edge (line number) of a visible line */ left(line: number | string | RegExp): [number, number] | null
}
export interface BoxOpts {
  /** chip on the top-left corner. Default: the layer name */ label?: string | false
  /** confidence printed after the label */ conf?: number
  /** only the four corners */ corners?: boolean
  /** ruler ticks along the bottom and left edges */ ticks?: boolean
  /** px coordinates at two corners */ coords?: boolean
  alpha?: number; size?: number; /** grow by px. Default 0 */ pad?: number
}
export interface Box extends Rect { x0: number; y0: number; x1: number; y1: number; cx: number; cy: number }
export interface MarkerOpts { kind?: 'square' | 'cross' | 'ring' | 'dot'; label?: string | string[] | false; size?: number; alpha?: number; text?: number }
export interface LeaderOpts {
  /** elbow: straight lines with corners · direct */ route?: 'elbow' | 'direct'
  /** elbow lane: x of the vertical part */ lane?: number
  /** y (or x with `side`) where the diagonal from the picture meets the lane */ gate?: number
  /** approach the target horizontally from a vertical gate line (panels at the side) */ side?: boolean
  /** end marks. Default 'both' */ dot?: boolean | 'from' | 'to' | 'both'
  alpha?: number
}
export interface RulerOpts {
  value: number
  /** fixed scale with a moving chip */ min?: number; max?: number
  /** without min/max: the tape slides under a fixed chip and shows this much. Default 1 */ span?: number
  label?: string; digits?: number
  /** position across (x for left/right, y for top/bottom) and extent along. Default: the picture's edges, middle half */ pos?: number; from?: number; to?: number
  size?: number
}
export interface TimelineOpts {
  /** waveform height. Default 56, 0 = none */ wave?: number
  /** curves drawn under the waveform, past bright, future dim. Default: first 3 params */ lanes?: Curve[]; laneH?: number
  events?: boolean | string[]
  /** named parts: `[[0,'dawn'],[8,'storm']]` */ sections?: [number, string][]
  /** second labels. Default true */ seconds?: boolean
  /** frame counter on the right. Default true */ counter?: boolean
  size?: number
}
export interface EventOpts { /** only events with these names */ names?: string[] }
export type Highlighter = CodeOpts['highlight']

/** results of h.at(): three numbers, but already on screen */
const ONSCREEN = new WeakSet<object>()
export class Hud {
  c: CanvasRenderingContext2D; f: Frame; W: number; H: number; px: number
  /** ink and paper, follow the look (and swap when the look is inverted) */ fg = '#fff'; bg = '#000'
  /** multiplies the opacity of everything drawn */ alpha = 1
  private hw: number
  constructor(c: CanvasRenderingContext2D, f: Frame) { this.c = c; this.f = f; this.px = f.px; this.W = f.W / f.px; this.H = f.H / f.px; this.hw = Math.max(1, Math.round(f.px)) / f.px }

  // ─── primitives ────────────────────────────────────────────────────────────
  /** snap to the device pixel grid */
  snap(v: number) { return Math.round(v * this.px) / this.px }
  /** world → design px, [x, y, depth] */
  at(p: Pt): [number, number, number] { const [x, y, z] = this.f.project(p.length < 3 ? [...p, 0] : p), q: [number, number, number] = [x / this.px, y / this.px, z]; ONSCREEN.add(q); return q }
  private ink(alpha: number, paper = false) { const c = this.c; c.globalAlpha = clamp(alpha * this.alpha); c.fillStyle = c.strokeStyle = paper ? this.bg : this.fg }
  /** filled rectangle snapped to pixels. `paper` paints with the background colour */
  rect(x: number, y: number, w: number, h: number, alpha = 1, paper = false) { this.ink(alpha, paper); const a = this.snap(x), b = this.snap(y); this.c.fillRect(a, b, this.snap(x + w) - a, this.snap(y + h) - b) }
  /** one device pixel line, crisp when horizontal or vertical */
  hair(x0: number, y0: number, x1: number, y1: number, alpha = TONE.mid, width = 1) {
    this.ink(alpha); const c = this.c, w = this.hw * width
    if (Math.abs(y0 - y1) < 0.01) { const a = this.snap(Math.min(x0, x1)); c.fillRect(a, this.snap(y0), this.snap(Math.max(x0, x1)) - a + this.hw, w) }
    else if (Math.abs(x0 - x1) < 0.01) { const a = this.snap(Math.min(y0, y1)); c.fillRect(this.snap(x0), a, w, this.snap(Math.max(y0, y1)) - a + this.hw) }
    else { c.lineWidth = w; c.beginPath(); c.moveTo(x0 + this.hw / 2, y0 + this.hw / 2); c.lineTo(x1 + this.hw / 2, y1 + this.hw / 2); c.stroke() }
  }
  /** hairline rectangle */
  frame(x: number, y: number, w: number, h: number, alpha = TONE.lo) {
    this.ink(alpha); const c = this.c, a = this.snap(x), b = this.snap(y), d = this.snap(x + w), e = this.snap(y + h), k = this.hw
    c.fillRect(a, b, d - a + k, k); c.fillRect(a, e, d - a + k, k); c.fillRect(a, b + k, k, e - b - k); c.fillRect(d, b + k, k, e - b - k)
  }
  /** polyline through [x0,y0,x1,y1,…] */
  poly(p: ArrayLike<number>, alpha = 1, width = 1) { if (p.length < 4) return; this.ink(alpha); const c = this.c; c.lineWidth = this.hw * width; c.lineJoin = 'round'; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke() }
  /** small filled square centred on a point: the end of a leader */
  dot(x: number, y: number, size = 6, alpha = 1) { this.rect(x - size / 2 + this.hw / 2, y - size / 2 + this.hw / 2, size, size, alpha) }
  /** draw with another ink, e.g. a dark panel under an inverted picture: `h.withInk('#fff', '#000', () => …)` */
  withInk(fg: string, bg: string, draw: () => void) { const a = this.fg, b = this.bg; this.fg = fg; this.bg = bg; draw(); this.fg = a; this.bg = b }
  /** draw everything inside at opacity k (0..1) */
  fade(k: number, draw: () => void) { if (k <= 0.002) return; const a = this.alpha; this.alpha = a * clamp(k); draw(); this.alpha = a }

  // ─── typography ────────────────────────────────────────────────────────────
  /** CSS font string of the house face, for direct use of `h.c`. Light type on dark looks bolder than dark on light: one weight step is taken off. `plate`: type drawn in paper colour */
  font(size: number, weight = 400, plate = false) { const w = light(plate ? this.bg : this.fg) && weight > 300 ? weight - 100 : weight; return `${w} ${size}px "Moon Mono ${w}", "Moon Mono"` }
  /** width of a string. The face is monospaced: 0.5 em per character */
  width(s: string, size = 24) { return s.length * size * 0.5 }
  /** One line of text; returns the x where it ends. */
  text(s: string, x: number, y: number, o: TextOpts = {}): number {
    const c = this.c, size = o.size ?? 24, w = this.width(s, size), align = o.align ?? 'left'
    if (s) {
      c.textAlign = align; c.textBaseline = 'alphabetic'; c.font = this.font(size, o.weight)
      if (o.halo) { this.ink((o.alpha ?? 1) * o.halo, true); c.lineWidth = size * 0.28; c.lineJoin = 'round'; c.strokeText(s, x, y) }
      this.ink(o.alpha ?? 1); c.fillText(s, x, y); c.globalAlpha = 1
    }
    return align === 'left' || align === 'start' ? x + w : align === 'center' ? x + w / 2 : x
  }
  /** Several lines on a baseline grid; returns the y of the next line. */
  lines(ls: string[], x: number, y: number, o: LinesOpts = {}) { const lead = o.lead ?? (o.size ?? 24) * 1.4; ls.forEach((s, i) => this.text(s, x, y + i * lead, o)); return y + ls.length * lead }
  /** Inverted label. `x` is where the text starts (or ends, align 'right'); the plate extends a little around it. Returns the plate. */
  chip(s: string, x: number, y: number, o: TextOpts & { pad?: number } = {}): Rect {
    const size = o.size ?? 24, pad = o.pad ?? size * 0.22, w = this.width(s, size), a = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x
    const r = { x: a - pad, y: y - size * 0.8, w: w + pad * 2, h: size * 1.08 }
    this.rect(r.x, r.y, r.w, r.h, o.alpha ?? 1)
    const c = this.c; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.font = this.font(size, o.weight ?? 500, true); this.ink(1, true); c.fillText(s, a, y); c.globalAlpha = 1
    return r
  }
  /** Number → string whose width stays put while it moves (3 decimals under 10, 2 under 100, …). Arrays are joined. */
  num(v: number | number[], digits?: number): string { return Array.isArray(v) ? v.map(x => fix(x, digits)).join(', ') : fix(v, digits) }
  /** first k (0..1) of a string */
  reveal(s: string, k: number) { return s.slice(0, Math.round(s.length * clamp(k))) }
  /** Typewriter, a function of time only; `\n` starts a new line. Returns true once complete. */
  type(s: string, x: number, y: number, o: TypeOpts & LinesOpts = {}): boolean {
    const { from = 0, cps = 28, until = Infinity, cursor = true } = o, t = this.f.t, size = o.size ?? 24, lead = o.lead ?? size * 1.4
    if (t < from) return false
    const n = Math.max(0, Math.min(s.length, Math.floor((t - from) * cps)) - (t > until ? Math.floor((t - until) * cps * 2) : 0)), ls = s.slice(0, n).split('\n'), last = ls.length - 1
    this.lines(ls, x, y, { ...o, lead })
    const busy = n < s.length && (n > 0 || t < until)
    if (cursor && (busy || (cursor === 'keep' && Math.floor(t * 2.5) % 2 === 0))) this.cursor(x + this.width(ls[last], size) + size * 0.08, y + last * lead, size, o.alpha)
    return n >= s.length
  }
  /** block cursor */
  cursor(x: number, y: number, size = 24, alpha = 1) { this.rect(x, y - size * 0.76, size * 0.46, size * 0.98, alpha) }
  /**
   * A formula, printed: `h.math('r = a e^{b\\theta}', x, y, {size: 44})`. A small part of TeX: `^ _ {} \\frac \\sqrt \\sum \\int \\mat{a & b \\\\ c & d} \\vec \\hat`, Greek, `\\sin…`;
   * `\\live{3.14}` a number of this frame on a plate, `\\on{k}{…}` lit by k, `\\text{…}`. In JS strings double the backslash or use String.raw. Returns its box.
   */
  math(tex: string, x: number, y: number, o: MathOpts = {}) { return math(this, tex, x, y, o) }
  /** A function, or points [x, y, …], on two axes. Returns (x, y) → px. */
  plot(x: number, y: number, w: number, h: number, f: ((x: number) => number) | ArrayLike<number>, o: PlotOpts = {}) { return plot(this, x, y, w, h, f, o) }
  /** Caption block, as in the opening of a mathematical film: title at 27px, smaller lines under it. `sub` may hold several lines. */
  equation(title: string, sub: string | string[] = [], x = 84, y = this.captionY, o: TextOpts = {}) {
    const size = o.size ?? 27; let yy = this.lines(title.split('\n'), x, y, { ...o, size, lead: size * 1.35 })
    return this.lines([sub].flat(), x, yy, { ...o, size: size * 0.78, lead: size * 1.15 })
  }
  /** baseline of the first caption line for this format */
  get captionY() { return this.H > this.W * 1.5 ? 300 : 116 }

  // ─── layout ────────────────────────────────────────────────────────────────
  /**
   * Rectangles for picture and panel. With `stage: split(…)` in the scene they match the camera automatically;
   * otherwise pass a kind and a fraction. `code` is the panel minus margins.
   */
  layout(kind: SplitKind = 'auto', o: { /** fraction kept by the picture. Default 0.6, 0.54 in square frames */ size?: number; margin?: number } = {}): { kind: Exclude<SplitKind, 'auto'>; pic: Rect; panel: Rect; code: Rect } {
    const { W, H } = this, st = this.f.stage, own = kind === 'auto' && o.size === undefined && st ? kindOf(st) : null
    const k = own ?? solve(kind, W > H), [x, y, w, h] = own ? st : stageOf(k, o.size ?? auto(W / H), W > H)
    const pic = { x: x * W, y: y * H, w: w * W, h: h * H }
    const panel = k === 'below' ? { x: 0, y: pic.h, w: W, h: H - pic.h } : k === 'above' ? { x: 0, y: 0, w: W, h: pic.y } : k === 'right' ? { x: pic.w, y: 0, w: W - pic.w, h: H } : { x: 0, y: 0, w: pic.x, h: H }
    const mx = o.margin ?? (panel.w > 900 ? 84 : 48), my = o.margin ?? (panel.h > 900 ? 60 : 36)
    return { kind: k, pic, panel, code: { x: panel.x + mx, y: panel.y + my, w: panel.w - mx * 2, h: panel.h - my * 2 } }
  }

  // ─── code ──────────────────────────────────────────────────────────────────
  /** Scrolling code panel. `h.code()` alone shows the scene's own source in the free part of the frame, with live values. */
  code(x?: number, y?: number, w?: number, h?: number, o: CodeOpts = {}): CodeView {
    const f = this.f
    if (x === undefined) { const r = this.layout().code; x = r.x; y = r.y; w = r.w; h = r.h }
    y ??= 0; w ??= this.W - x - 84; h ??= this.H - y - 84
    const size = o.size ?? 24, lead = o.lead ?? size * 1.4, cw = size / 2, fadeN = o.fade ?? 2, source = o.source ?? f.source
    const digits = Math.max(3, String(source.split('\n').length).length), gut = o.numbers === false ? 0 : (digits + 2) * cw, cols = Math.floor((w - gut) / cw)
    const doc = parse(source, { cols, lang: o.lang, whole: o.whole || (o.source !== undefined && o.whole !== false), clip: o.clip }), rows = doc.rows, N = rows.length
    const vis = Math.max(1, Math.floor(h / lead)), view: CodeRow[] = []
    // scroll position, in rows
    const rowOf = (l: number) => { let i = rows.findIndex(r => r.n >= l); if (i < 0) i = N - 1; return i }
    const marks = o.marks?.length ? o.marks.map(m => ({ t: m.t, line: m.line ?? rows.find(r => matches(r.text, m.match!))?.n ?? 1 })).sort((a, b) => a.t - b.t) : doc.marks
    const max = Math.max(0, N - vis), read = vis * 0.36, clampS = (s: number) => (o.loop ? s : clamp(s, 0, max))
    let mi = -1; for (let i = 0; i < marks.length; i++) if (marks[i].t <= f.t + 1e-6) mi = i
    let s = 0; const sc = o.scroll ?? 'time'
    if (sc === 'time' && marks.length) {
      const to = (i: number) => (i < 0 ? 0 : clampS(rowOf(marks[i].line) - read))
      s = mi < 0 ? 0 : lerp(to(mi - 1), to(mi), easing('inOutCubic')(clamp((f.t - marks[mi].t) / 0.7)))
    } else if (sc === 'time') s = o.loop ? f.p * N : Math.min(max * clamp((f.p - 0.03) / 0.94), Math.max(0, f.t - f.dur * 0.03) * (o.speed ?? 2.5))
    else if (sc !== 'none') { const l = typeof sc === 'function' ? sc(f) : sc, i = rowOf(Math.floor(l)); s = clampS(i + (l % 1) - read) }
    // live values
    const live = o.live === false ? null : o.live ?? this.params(), keys = live ? Object.keys(live) : []
    const re = keys.length ? liveRe(keys) : null
    const hl = this.highlighter(o.highlight, source, rows), markLine = mi >= 0 && marks[mi] ? marks[mi].line : -1
    const base = typeof o.active === 'number' ? o.active : 1, act = typeof o.active === 'function' ? o.active : null
    const rank = once(f.at, `rk${cols}|${source.length}|${keys.length}`, () => { let k = 0; return rows.map(r => ((re && ((re.lastIndex = 0), re.test(r.text))) || (o.live !== false && r.def && r.def in f.P) ? k++ : -1)) })
    const x0 = x + gut, first = Math.floor(s) - 1
    for (let i = first; i <= first + vis + 2; i++) {
      const r = o.loop && N ? rows[((i % N) + N) % N] : rows[i]; if (!r) continue
      const k = i - s, end = vis - 1 - k
      let a = lerp(1, clamp((k + 1) / fadeN), o.loop ? 1 : clamp(s)) * lerp(1, clamp((end + 1) / fadeN), o.loop ? 1 : clamp(max - s)) * base
      if (k < -1 || end < -1) a = 0
      if (a <= 0.01) continue
      if (act && !act(r.text, r.n, f)) a *= 0.45
      const by = y + k * lead + size, lit = Math.max(hl ? hl(r) : 0, r.n === markLine ? 1 : 0), hasNum = gut && !r.cont
      if (hasNum) this.text(String(r.n).padStart(digits, '0'), x, by, { size: size * 0.8, alpha: a * (lit > 0.3 ? TONE.mid : TONE.lo) })
      if (o.guides !== false && !r.cont) for (let g = 2; g < r.indent; g += 2) { this.ink(a * 0.18); this.c.fillRect(this.snap(x0 + (g - 2) * cw + cw * 0.4), by - size * 1.05, this.hw, lead) }
      let shown = r.text.length, cut = false
      if (r.text.length > cols) { shown = cols - 1; cut = true }
      if (o.typing) { const q = clamp((end + 0.2) / o.typing); if (q < 1) { shown = Math.min(shown, Math.floor(r.text.length * q)); cut = true } }
      let [x1, hasLive] = this.row(r, x0, by, size, a, lit, live, re, shown)
      if (o.live !== false && r.def && r.def in f.P && !cut && lit < 0.02) { const v = this.num(f.P[r.def]); if (x1 + (v.length + 2) * cw < x + w) { this.chip(v, x1 + cw, by, { size, alpha: a, pad: size * 0.1 }); x1 += (v.length + 1) * cw + size * 0.1; hasLive = true } }
      if (cut) this.cursor(x1 + cw * 0.15, by, size, a)
      view.push({ n: r.n, text: r.text, cont: r.cont, x, x0: x0 + r.indent * cw, x1: cut ? x1 + cw : x1, y: by - size * 0.28, alpha: a, lit, live: hasLive, rank: rank[rows.indexOf(r)] })
    }
    this.c.globalAlpha = 1
    const find = (l: number | string | RegExp) => view.find(r => (typeof l === 'number' ? r.n === l : matches(r.text, l)))
    return { rows: view, rect: { x, y, w, h }, at: l => { const r = find(l); return r ? [r.x1, r.y] : null }, left: l => { const r = find(l); return r ? [r.x, r.y] : null } }
  }
  private row(r: Row, x: number, y: number, size: number, a: number, lit: number, live: Record<string, any> | null, re: RegExp | null, shown: number): [number, boolean] {
    const cw = size / 2, c = this.c; let shift = 0, pos = 0, has = false
    const spans: { a: number; b: number; s: string }[] = []
    if (re && live) { re.lastIndex = 0; for (let m; (m = re.exec(r.text)); ) if (m.index < shown) { const v = live[m[0]], s = typeof v === 'string' ? v : this.num(v); spans.push({ a: m.index, b: m.index + m[0].length, s }); shift += s.length - m[0].length } }
    if (lit > 0.02) { const len = Math.min(shown, r.text.length) - r.indent + shift; this.rect(x + r.indent * cw - size * 0.22, y - size * 0.86, len * cw + size * 0.44, size * 1.16, a * lit) }
    const inv = lit > 0.5; shift = 0
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'
    const emit = (p: number, q: number) => {
      for (const t of r.runs) {
        const i = Math.max(t.a, p), j = Math.min(t.b, q); if (j <= i) continue
        const s = r.text.slice(i, j); if (!s.trim()) continue
        c.font = this.font(size, inv ? 500 : WEIGHT[t.k], inv); this.ink(a * (inv ? 1 : ALPHA[t.k]), inv); c.fillText(s, x + (i + shift) * cw, y)
      }
    }
    for (const v of spans) {
      emit(pos, v.a); const vx = x + (v.a + shift) * cw; has = true
      if (inv) { c.font = this.font(size, 600, true); this.ink(a, true); c.fillText(v.s, vx, y) }
      else this.chip(v.s, vx, y, { size, alpha: a, pad: size * 0.1 })
      shift += v.s.length - (v.b - v.a); pos = v.b
    }
    emit(pos, Math.min(shown, r.text.length))
    return [x + (Math.min(shown, r.text.length) + shift) * cw, has]
  }
  /** `{ 'P.k': value }` for every param of the scene */
  params(): Record<string, any> { const o: Record<string, any> = {}; for (const k in this.f.P) { o[`P.${k}`] = this.f.P[k]; o[`f.P.${k}`] = this.f.P[k] } return o }
  private highlighter(hl: Highlighter, source: string, rows: Row[]): ((r: Row) => number) | null {
    const f = this.f
    if (typeof hl === 'function') return r => (r.cont ? 0 : +hl(r.text, r.n, f))
    if (hl) return r => (hl.some(h => (typeof h === 'number' ? h === r.n : matches(r.text, h))) ? 1 : 0)
    if (!f.audio.events.length) return null
    const ev = eventsOf(f), heat = new Map<number, number>()
    for (let i = after(ev, f.t + 1e-6) - 1; i >= 0 && ev[i].t > f.t - 0.45; i--) {
      const k = clamp(1.6 - (f.t - ev[i].t) / 0.28), n = ev[i].name
      for (const l of once(f.at, `ln${source.length}|${rows.length}|${n}`, () => rows.filter(r => r.text.includes(`'${n}'`) || r.text.includes(`"${n}"`) || r.text.includes(`.${n}(`)).slice(0, 2).map(r => r.n))) heat.set(l, Math.max(heat.get(l) ?? 0, k))
    }
    return r => (r.cont ? 0 : heat.get(r.n) ?? 0)
  }

  // ─── picture annotations ───────────────────────────────────────────────────
  /** Box of a tracked layer (`track: true`) in design px, or null when it isn't on screen. */
  boxOf(b: string | number[], pad = 0): Box | null {
    let r: number[]
    if (typeof b === 'string') { const q = this.f.boxes[b]; if (!q || q[2] - q[0] < 1 || q[3] - q[1] < 1) return null; r = q.map(v => v / this.px) } else r = b
    const x0 = r[0] - pad, y0 = r[1] - pad, x1 = r[2] + pad, y1 = r[3] + pad
    return { x0, y0, x1, y1, x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
  }
  /** Detection box around a tracked layer (by name) or `[x0,y0,x1,y1]` in design px. Returns its geometry for leaders, or null. */
  box(b: string | number[], o: BoxOpts = {}): Box | null {
    const r = this.boxOf(b, o.pad ?? 0); if (!r) return null
    const { x0, y0, x1, y1, w, h } = r, a = o.alpha ?? TONE.mid, size = o.size ?? 22
    if (o.corners) { const l = Math.min(28, w / 4, h / 4); for (const [x, sx] of [[x0, 1], [x1, -1]]) for (const [y, sy] of [[y0, 1], [y1, -1]]) { this.hair(x, y, x + sx * l, y, a); this.hair(x, y, x, y + sy * l, a) } }
    else this.frame(x0, y0, w, h, a)
    if (o.ticks) { this.ticksAlong(x0, x1, i => this.hair(i.p, y1, i.p, y1 + (i.major ? 11 : 6), a)); this.ticksAlong(y0, y1, i => this.hair(x0, i.p, x0 - (i.major ? 11 : 6), i.p, a)) }
    if (o.coords) { this.text(`${x0.toFixed(0)}, ${y0.toFixed(0)}`, x1 - 6, y0 + 18, { size: 14, align: 'right', alpha: TONE.mid, halo: 0.6 }); this.text(`${w.toFixed(0)} × ${h.toFixed(0)}`, x1 - 6, y1 - 8, { size: 14, align: 'right', alpha: TONE.mid, halo: 0.6 }) }
    const label = o.label ?? (typeof b === 'string' ? b : false)
    if (label !== false) { const s = o.conf === undefined ? label : `${label}  ${o.conf.toFixed(2)}`, pad = size * 0.22, y = y0 - size * 0.28 < size ? y0 + size * 0.8 : y0 - size * 0.28 + this.hw; this.chip(s, clamp(x0 + pad, pad, Math.max(pad, this.W - this.width(s, size) - pad)), y, { size }) }
    return r
  }
  private ticksAlong(a: number, b: number, draw: (i: { p: number; major: boolean }) => void, step = 24) { const n = Math.floor((b - a) / step); for (let i = 0; i <= n; i++) draw({ p: a + i * step, major: i % 5 === 0 }) }
  /**
   * Tracking graph: a small square on every point, its id and coordinates, hairlines between neighbours. Points: `placeOf(m, shot, f).spots`, world [x,y,z] or design px [x,y].
   * `near` longest line in design px (default 220), `links` per point (2), `size` of the squares (12), `labels` 'id' | 'xy' | 'both' | false (default 'both'), `every` labels one in n (1), `color` css colour of the squares, `fill` them (default true).
   */
  net(points: (Pt | { id: number; px: number[] })[], o: { near?: number; links?: number; size?: number; labels?: 'id' | 'xy' | 'both' | false; every?: number; color?: string; fill?: boolean; alpha?: number; text?: number } = {}) {
    const P = points.flatMap((p, i) => { if (!Array.isArray(p)) return [{ id: (p as any).id as number, x: (p as any).px[0] as number, y: (p as any).px[1] as number }]; if (p.length < 3) return [{ id: i, x: p[0], y: p[1] }]; const q = this.at(p as number[]); return q[2] > 0 ? [{ id: i, x: q[0], y: q[1] }] : [] }).filter(p => p.x > -50 && p.y > -50 && p.x < this.W + 50 && p.y < this.H + 50)
    const a = o.alpha ?? 1, near = o.near ?? 220, s = o.size ?? 12, done = new Set<string>()
    for (const p of P) for (const q of P.filter(q => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < near).sort((u, v) => Math.hypot(u.x - p.x, u.y - p.y) - Math.hypot(v.x - p.x, v.y - p.y)).slice(0, o.links ?? 2)) { const k = p.id < q.id ? `${p.id} ${q.id}` : `${q.id} ${p.id}`; if (done.has(k)) continue; done.add(k); this.hair(p.x, p.y, q.x, q.y, a * TONE.mid * (1 - 0.7 * Math.hypot(q.x - p.x, q.y - p.y) / near)) }
    const draw = () => { for (const p of P) { if (o.fill !== false) this.rect(p.x - s / 2, p.y - s / 2, s, s, a); else this.frame(p.x - s / 2, p.y - s / 2, s, s, a) } }; if (o.color) this.withInk(o.color, this.bg, draw); else draw()
    const l = o.labels ?? 'both', t = o.text ?? 14; if (l) for (const p of P) if (p.id % (o.every ?? 1) === 0) this.text([l !== 'xy' && String(p.id).padStart(2, '0'), l !== 'id' && `${p.x.toFixed(0)},${p.y.toFixed(0)}`].filter(Boolean).join('  '), p.x + s / 2 + 5, p.y + t * 0.35, { size: t, alpha: a * 0.85, halo: 0.5 })
    return P
  }
  /**
   * Blob tracking as it looks: a box on every blob, its data, lines between neighbours, the path it came by. Give it `f.blobs` (scene option `blobs`) or `seen.on(f, shot)` (`blobsOf`).
   * `box` 'frame' (default) | 'corners' | 'circle' | 'cross' | false · `label` 'id' | 'xy' (default) | 'size' | 'area' | false or a function of the blob · `links` lines per blob to the nearest ones (1), `near` longest, design px (600), `curve` them 0..1 · `trail` (true) · `pad` around the box (6) · `text` size of the type (16) · `chip` inverted labels · `color` css colour, or 'own' = the colour of each blob.
   */
  blobs(list: Blob[] = this.f.blobs, o: { box?: 'frame' | 'corners' | 'circle' | 'cross' | false; label?: 'id' | 'xy' | 'size' | 'area' | false | ((b: Blob, i: number) => string); links?: number; near?: number; curve?: number; trail?: boolean; pad?: number; text?: number; chip?: boolean; color?: string; alpha?: number; width?: number } = {}) {
    const a = o.alpha ?? 1, pad = o.pad ?? 6, size = o.text ?? 16, near = o.near ?? 600, done = new Set<string>(), W = o.width ?? 1.4, c = this.c
    const each = (b: Blob, draw: () => void) => { const k = a * clamp(b.age / 0.12 + 0.35) * (b.live ? 1 : 0.4), col = o.color === 'own' ? `rgb(${b.color.map(v => Math.round(90 + v * 165)).join(',')})` : o.color, go = () => this.fade(k, draw); if (col) this.withInk(col, this.bg, go); else go() }
    for (const p of list) for (const q of list.filter(q => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < near).sort((u, v) => Math.hypot(u.x - p.x, u.y - p.y) - Math.hypot(v.x - p.x, v.y - p.y)).slice(0, o.links ?? 1)) {
      const k = p.id < q.id ? `${p.id} ${q.id}` : `${q.id} ${p.id}`; if (done.has(k)) continue; done.add(k)
      each(p, () => { if (!o.curve) { this.poly([p.x, p.y, q.x, q.y], TONE.mid, W); return } const s = o.curve * (p.id < q.id ? 0.35 : -0.35), mx = (p.x + q.x) / 2 - (q.y - p.y) * s, my = (p.y + q.y) / 2 + (q.x - p.x) * s, l: number[] = []; for (let i = 0; i <= 20; i++) { const u = i / 20, v = 1 - u; l.push(v * v * p.x + 2 * u * v * mx + u * u * q.x, v * v * p.y + 2 * u * v * my + u * u * q.y) } this.poly(l, TONE.mid, W) })
    }
    list.forEach((b, i) => each(b, () => {
      const x = b.bx - pad, y = b.by - pad, w = b.w + pad * 2, h = b.h + pad * 2, kind = o.box ?? 'frame'
      if (o.trail !== false && b.trail.length > 1) this.poly(b.trail.flat(), TONE.mid, W)
      if (kind === 'frame') this.poly([x, y, x + w, y, x + w, y + h, x, y + h, x, y], 1, W); else if (kind === 'corners') this.box([x, y, x + w, y + h], { corners: true, label: false, alpha: 1 })
      else if (kind === 'circle') { c.globalAlpha = clamp(this.alpha); c.strokeStyle = this.fg; c.lineWidth = Math.max(1, W) ; c.beginPath(); c.arc(b.x, b.y, Math.max(w, h) / 2, 0, 7); c.stroke() } else if (kind === 'cross') { const r = Math.min(26, Math.max(w, h) / 2); this.hair(b.x - r, b.y, b.x + r, b.y, 1, W); this.hair(b.x, b.y - r, b.x, b.y + r, 1, W) }
      this.dot(b.x, b.y, 5)
      const l = o.label ?? 'xy', s = typeof l === 'function' ? l(b, i) : l === 'id' ? String(b.id).padStart(3, '0') : l === 'xy' ? `x ${b.x.toFixed(0).padStart(4)}  y ${b.y.toFixed(0).padStart(4)}` : l === 'size' ? `${b.w.toFixed(0)}x${b.h.toFixed(0)}` : l === 'area' ? `${(b.area * 100).toFixed(2)}%` : ''
      if (s) { const up = y - size * 0.5 > size, tx = clamp(x, 4, Math.max(4, this.W - this.width(s, size) - 8)), ty = up ? y - size * 0.45 : y + h + size * 1.05; if (o.chip) this.chip(s, tx + size * 0.22, ty, { size }); else this.text(s, tx, ty, { size, halo: 0.6 }) }
    }))
    return list
  }
  /** Mark a point: `[x,y,z]` is world space, `[x,y]` design px. Default label: its px coordinates. Returns [x,y] or null when behind the camera. */
  marker(p: Pt, o: MarkerOpts = {}): [number, number] | null {
    let x = p[0], y = p[1]; if (p.length > 2) { const q = ONSCREEN.has(p) ? p as number[] : this.at(p); if (q[2] <= 0) return null; x = q[0]; y = q[1] }
    const a = o.alpha ?? 1, k = o.kind ?? 'cross', s = o.size ?? (k === 'ring' ? 40 : k === 'dot' ? 7 : 12)
    if (k === 'square') this.frame(x - s / 2, y - s / 2, s, s, a)
    else if (k === 'dot') this.dot(x, y, s, a)
    else if (k === 'cross') { this.hair(x - s / 2, y, x + s / 2, y, a); this.hair(x, y - s / 2, x, y + s / 2, a) }
    else { this.ink(a); const c = this.c; c.lineWidth = this.hw * 1.5; c.beginPath(); c.arc(x, y, s / 2, 0, 7); c.stroke(); for (let i = 0; i < 8; i++) { const C = Math.cos(i * Math.PI / 4), S = Math.sin(i * Math.PI / 4), r = s / 2; this.hair(x + C * r, y + S * r, x + C * (r - 5), y + S * (r - 5), a) } }
    const label = o.label ?? `${x.toFixed(0)}, ${y.toFixed(0)}`, size = o.text ?? 15
    if (label !== false) this.lines([label].flat(), x + s / 2 + 6, y + (k === 'cross' ? -4 : size * 0.3), { size, lead: size * 1.15, alpha: a, halo: 0.7 })
    return [x, y]
  }
  /** Dimension line |—— 625.1 ——| between two points (design px). Default label: its length. */
  measure(a: Pt, b: Pt, o: { label?: string | false; alpha?: number; size?: number; ticks?: number } = {}) {
    const al = o.alpha ?? TONE.mid, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d, k = o.ticks ?? 11, size = o.size ?? 20
    this.hair(a[0], a[1], b[0], b[1], al)
    for (const p of [a, b]) this.hair(p[0] - nx * k, p[1] - ny * k, p[0] + nx * k, p[1] + ny * k, al)
    const s = o.label ?? d.toFixed(1); if (s !== false) this.text(s, b[0] - 10, b[1] + size * 1.35, { size, align: 'right', halo: 0.6 })
  }
  /** Hairline from a point of the picture to a line of code. Elbow: diagonal to the `gate`, then along the lane, then into the target. */
  leader(from: Pt, to: Pt, o: LeaderOpts = {}) {
    const a = o.alpha ?? TONE.mid, dot = o.dot ?? 'both', [x0, y0] = from, [x1, y1] = to
    if (o.route === 'direct') this.hair(x0, y0, x1, y1, a)
    else if (o.side) { const g = o.gate ?? lerp(x0, x1, 0.7); this.hair(x0, y0, g, y1, a); this.hair(g, y1, x1, y1, a) }
    else { const lane = o.lane ?? x1 + 40, g = o.gate ?? (y0 + y1) / 2; this.hair(x0, y0, lane, g, a); this.hair(lane, g, lane, y1, a); this.hair(lane, y1, x1, y1, a) }
    if (dot === true || dot === 'both' || dot === 'from') this.dot(x0, y0, 7, Math.min(1, a * 1.8))
    if (dot === true || dot === 'both' || dot === 'to') this.dot(x1, y1, 5, Math.min(1, a * 1.8))
  }
  /** Many hairlines converging from points (world `[x,y,z]` or px `[x,y]`) to one place. */
  fan(points: Pt[], to: Pt, o: { alpha?: number; dots?: boolean } = {}) {
    const a = o.alpha ?? 0.22, c = this.c; const ps = points.map(p => (p.length > 2 && !ONSCREEN.has(p) ? this.at(p) : p)).filter(p => p.length < 3 || p[2]! > 0)
    this.ink(a); c.lineWidth = this.hw; c.beginPath(); for (const p of ps) { c.moveTo(p[0], p[1]); c.lineTo(to[0], to[1]) } c.stroke()
    if (o.dots !== false) for (const p of ps) this.dot(p[0], p[1], 4, Math.min(1, a * 3))
  }
  /** Words such as `kick(0.25, 0.95)` that appear over the picture when they fire and fade. Events with `pos: [x,y,z]` appear there; others are scattered without ever overlapping. */
  eventLabels(o: EventOpts & { /** default: the lower half of the picture */ area?: Rect; /** seconds. Default 1.1 */ life?: number; size?: number; markers?: boolean } = {}) {
    const f = this.f, size = o.size ?? 19, life = o.life ?? 1.1, ev = this.events(o.names), pic = this.layout().pic
    const r = o.area ?? { x: pic.x + pic.w * 0.14, y: pic.y + pic.h * 0.5, w: pic.w * 0.72, h: pic.h * 0.4 }
    const pos = scatter(ev, ev, r.w, r.h, size / 2, size * 1.6, life)
    for (let i = after(ev, f.t + 1e-6) - 1; i >= 0 && ev[i].t > f.t - life; i--) {
      const e = ev[i], a = 1 - smooth(life * 0.35, life, f.t - e.t), p = e.pos ? this.at(e.pos) : pos[i] ? [pos[i]![0] + r.x, pos[i]![1] + r.y, 1] : null
      if (!p || p[2] <= 0) continue
      if (o.markers || e.pos) { this.frame(p[0] - 5, p[1] - 5, 10, 10, a); this.text(eventText(e), p[0] - 5, p[1] - 11, { size, alpha: a, halo: 0.55 }) } else this.text(eventText(e), p[0], p[1], { size, alpha: a, halo: 0.55 })
    }
  }
  /** Events in time order: the audio's, or, in a silent scene, params crossing quarters of their range. */
  events(names?: string[]): AudioEvent[] { const all = eventsOf(this.f); return names ? once(all, `only${names}`, () => all.filter(e => names.includes(e.name))) : all }

  // ─── instruments ───────────────────────────────────────────────────────────
  /** Vertical or horizontal scale with a value chip, standing on an edge of the picture. */
  ruler(edge: 'left' | 'right' | 'top' | 'bottom', o: RulerOpts) {
    const p = this.layout().pic, vert = edge === 'left' || edge === 'right', size = o.size ?? 16, dir = edge === 'left' || edge === 'top' ? 1 : -1
    const pos = o.pos ?? { left: p.x, right: p.x + p.w, top: p.y, bottom: p.y + p.h }[edge], [L0, L] = vert ? [p.y, p.h] : [p.x, p.w], a = o.from ?? L0 + L * 0.25, b = o.to ?? L0 + L * 0.75, len = b - a, mid = (a + b) / 2
    const fixed = o.min !== undefined && o.max !== undefined, span = fixed ? o.max! - o.min! : o.span ?? 1, step = nice(span / (len / 58)), sub = step / 5, s = vert ? -1 : 1
    const at = (v: number) => (fixed ? (vert ? b : a) + (s * (v - o.min!) / span) * len : mid + (s * (v - o.value) / span) * len)
    const lo = fixed ? o.min! : o.value - span / 2, hi = fixed ? o.max! : o.value + span / 2, dg = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)), here = fixed ? at(clamp(o.value, lo, hi)) : mid
    for (let i = Math.ceil(lo / sub - 1e-6); i <= hi / sub + 1e-6; i++) {
      const v = i * sub, q = at(v), major = i % 5 === 0, al = (fixed ? 1 : smooth(0, 0.16, 0.5 - Math.abs(q - mid) / len)) * (major ? 1 : TONE.mid), l = major ? 20 : 10
      if (al < 0.02) continue
      if (vert) this.hair(pos, q, pos + dir * l, q, al); else this.hair(q, pos, q, pos + dir * l, al)
      if (major && Math.abs(q - here) > size * (vert ? 1.5 : 2.6)) vert ? this.text(v.toFixed(dg), pos + dir * 28, q + size * 0.3, { size, alpha: al, align: dir > 0 ? 'left' : 'right' }) : this.text(v.toFixed(dg), q, pos + dir * 30 + (dir > 0 ? size * 0.7 : 0), { size, alpha: al, align: 'center' })
    }
    const v = this.num(o.value, o.digits ?? Math.min(3, dg + 1)), cs = size * 1.25
    if (vert) { this.chip(v, pos + dir * 10, here + cs * 0.27, { size: cs, align: dir > 0 ? 'left' : 'right' }); if (o.label) this.text(o.label, pos + dir * 10, a - 12, { size, alpha: TONE.mid, align: dir > 0 ? 'left' : 'right' }) }
    else { this.chip(v, here, pos + (dir > 0 ? cs * 1.0 : -cs * 0.45), { size: cs, align: 'center' }); if (o.label) this.text(o.label, a - 14, pos + dir * 14 + 5, { size, align: 'right' }) }
  }
  /** Ribbon of ticks along the top; events slide under a fixed playhead. */
  ticks(o: EventOpts & { x?: number; y?: number; w?: number; /** seconds visible. Default 4 */ window?: number; rows?: number; size?: number; /** number the ticks by 'frames' or 'seconds' */ unit?: 'frames' | 'seconds' } = {}) {
    const f = this.f, p = this.layout().pic, x = o.x ?? p.x, y = o.y ?? p.y, w = o.w ?? p.w, win = o.window ?? 4, size = o.size ?? 16, cx = x + w / 2, pps = w / win, c = this.c
    const frames = o.unit !== 'seconds', major = frames ? nice((130 / pps) * f.fps) : nice(130 / pps), sub = major / 5, now = frames ? f.t * f.fps : f.t, ppu = frames ? pps / f.fps : pps
    c.save(); c.beginPath(); c.rect(x, y, w, 130); c.clip()
    const top = frames ? f.dur * f.fps : f.dur
    for (let i = Math.max(0, Math.ceil((now - w / 2 / ppu) / sub)); i * sub <= Math.min(top, now + w / 2 / ppu); i++) { const q = cx + (i * sub - now) * ppu, M = i % 5 === 0; this.hair(q, y, q, y + (M ? 24 : 12), M ? 1 : TONE.mid); if (M && Math.abs(q + 20 - cx) > 44) this.text(String(+(i * sub).toFixed(2)), q + 7, y + 24, { size, alpha: TONE.mid }) }
    const ev = this.events(o.names), R = stack(ev, ev, pps, size / 2, o.rows ?? 3)
    for (let i = after(ev, f.t - win); i < ev.length && ev[i].t < f.t + win / 2; i++) {
      const e = ev[i], q = cx + (e.t - f.t) * pps, past = e.t <= f.t, hot = past ? clamp(1 - (f.t - e.t) / 0.5) : 0, al = past ? Math.max(TONE.mid, hot) : 1, r = R[i]
      if (r >= 0) { const by = y + 47 + r * size * 1.15; this.rect(q, y, 3, 10, al); this.hair(q, by - size * 0.72, q, by + 2, al); this.text(eventText(e), q + 6, by, { size, alpha: al, halo: 0.6 }) } else this.rect(q, y, 3, 10, al)
    }
    c.restore()
    this.rect(cx - 14, y, 28, 24, 1, true); this.ink(1); c.beginPath(); c.moveTo(cx - 9, y + 4); c.lineTo(cx + 9, y + 4); c.lineTo(cx, y + 22); c.closePath(); c.fill()
  }
  /** Whole-scene timeline: waveform (played bright, rest dim), seconds, events, param lanes, playhead, frame counter. Returns its height. */
  timeline(x: number, y: number, w: number, o: TimelineOpts = {}): number {
    const f = this.f, c = this.c, size = o.size ?? 16, counter = o.counter !== false, gut = counter || o.lanes?.length !== 0 ? 84 : 0, W = w - gut, wh = o.wave ?? 56, X = (t: number) => x + (t / f.dur) * W, px = X(f.t); let yy = y
    if (wh) {
      const n = Math.max(16, Math.round(W / 2)), e = envelope(f, n), my = yy + wh / 2, cut = Math.round(f.p * n)
      const part = (a: number, b: number, al: number) => { if (b - a < 1) return; this.ink(al); c.beginPath(); for (let i = a; i < b; i++) { const h = Math.max(0.5, e[i] * wh / 2); i === a ? c.moveTo(x + i * 2, my - h) : c.lineTo(x + i * 2, my - h) } for (let i = b - 1; i >= a; i--) c.lineTo(x + i * 2, my + Math.max(0.5, e[i] * wh / 2)); c.closePath(); c.fill() }
      part(0, cut, 1); part(Math.max(0, cut - 1), n, TONE.lo); yy += wh + 10
    }
    if (counter) { const tot = Math.round(f.dur * f.fps); this.text(String(Math.min(f.n, tot)).padStart(String(tot).length, '0'), x + W + 14, y + size * 1.1, { size: size * 1.3, weight: 500 }); this.text(`/${tot}`, x + W + 14, y + size * 2.4, { size, alpha: TONE.mid }) }
    if (o.seconds !== false) {
      const st = nice(f.dur / (W / 110)), n = Math.round(f.dur / (st / 4)); this.hair(x, yy, x + W, yy, TONE.lo)
      for (let i = 0; i <= n; i++) { const q = X(i * st / 4); if (q > x + W + 1) break; const M = i % 4 === 0; this.hair(q, yy, q, yy + (M ? 16 : 6), M ? TONE.mid : TONE.lo); if (M && q < x + W - size) this.text(String(+(i * st / 4).toFixed(2)), q + 6, yy + 16, { size: size * 0.95, alpha: TONE.mid }) }
      yy += 26
    }
    if (o.sections) { o.sections.forEach(([t, s], i) => { const e = o.sections![i + 1]?.[0] ?? f.dur, on = f.t >= t && f.t < e, q = X(t); this.hair(q, yy, q, yy + size * 1.1, on ? 1 : TONE.lo); if (this.width(s, size) < X(e) - q) on ? this.chip(s, q + size * 0.35, yy + size * 0.85, { size }) : this.text(s, q + 6, yy + size * 0.85, { size, alpha: TONE.mid }) }); yy += size * 1.5 }
    if (o.events !== false) { const ev = this.events(Array.isArray(o.events) ? o.events : undefined); if (ev.length) { const past = after(ev, f.t + 1e-6); let last = -9; for (let i = 0; i < ev.length; i++) { const q = this.snap(X(ev[i].t)); if (q - last < 1.5) continue; last = q; this.hair(q, yy, q, yy + 12, i < past ? 1 : TONE.lo) } yy += 22 } }
    const lanes = o.lanes ?? Object.keys(f.P).slice(0, 3), lh = o.laneH ?? 16
    lanes.forEach((k, li) => {
      const [a, b] = range(f, k), n = Math.round(W / 3), make = () => { const p = new Float32Array((n + 1) * 2); for (let i = 0; i <= n; i++) { p[i * 2] = i / n; p[i * 2 + 1] = 1 - (sample(f, k, (i / n) * f.dur) - a) / (b - a) } return p }
      const p = typeof k === 'string' ? once(f.at, `lane${k}|${n}`, make) : make(), top = yy + li * lh, q = p.map((v, i) => (i & 1 ? top + clamp(v) * (lh - 5) : x + v * W)), cut = Math.min(n + 1, Math.floor(f.p * n) + 1)
      this.poly(q.subarray((cut - 1) * 2), TONE.lo); this.poly(q.subarray(0, cut * 2), 1)
      if (typeof k === 'string' && gut) this.text(k.slice(0, 8), x + W + 14, top + lh * 0.72, { size: size * 0.95, alpha: TONE.mid })
    })
    yy += lanes.length * lh; this.rect(px - 1, y - 4, 2, yy - y + 6, 1); return yy - y
  }
  /** Oscilloscope of one channel, or both stacked ('LR'). Locked on a zero crossing so it stands still. */
  wave(x: number, y: number, w: number, h: number, o: { ch?: 'L' | 'R' | 'LR'; /** seconds. Default 0.05 */ window?: number; frame?: boolean; gain?: number } = {}) {
    if (o.ch === 'LR' || !o.ch) { this.wave(x, y, w, h / 2, { ...o, ch: 'L', frame: false }); this.wave(x, y + h / 2, w, h / 2, { ...o, ch: 'R', frame: false }); if (o.frame !== false) { this.frame(x, y, w, h); this.hair(x, y + h / 2, x + w, y + h / 2, TONE.lo) } return }
    const au = this.f.audio, d = o.ch === 'R' ? au.R : au.L, N = Math.round((o.window ?? 0.05) * au.sr), my = y + h / 2; let i0 = Math.max(0, Math.round(this.f.t * au.sr))
    if (o.frame !== false) this.frame(x, y, w, h)
    for (let i = i0; i < i0 + N && i + 1 < au.L.length; i++) if (au.L[i] <= 0 && au.L[i + 1] > 0) { i0 = i; break }
    let pk = 0; const n = Math.round(w / 1.5), p = new Float32Array(n * 2); for (let i = 0; i < N; i += 4) pk = Math.max(pk, Math.abs(d[i0 + i] ?? 0))
    const g = (o.gain ?? 1 / Math.max(0.12, pk)) * h * 0.36
    for (let i = 0; i < n; i++) { p[i * 2] = x + 2 + (i / (n - 1)) * (w - 4); p[i * 2 + 1] = my - clamp((d[i0 + Math.round((i / n) * N)] ?? 0) * g, -h / 2, h / 2) }
    this.poly(p, 1); this.text(pk.toFixed(3), x + w - 5, y + 14, { size: 14, align: 'right', halo: 0.8 })
  }
  /** XY scope: left channel against right. A ratio of two frequencies draws a rose. */
  scope(x: number, y: number, size: number, o: { /** seconds. Default 0.08 */ window?: number; /** 'L/R' upright, or rotated 45° so mono is vertical */ rotate?: boolean; frame?: boolean; line?: boolean } = {}) {
    const au = this.f.audio, N = Math.round((o.window ?? 0.08) * au.sr), n = 1100, i0 = Math.max(0, Math.round(this.f.t * au.sr) - N), cx = x + size / 2, cy = y + size / 2, c = this.c, p = new Float32Array(n * 2); let pk = 0.08
    if (o.frame !== false) { this.frame(x, y, size, size); this.hair(cx, y, cx, y + size, 0.16); this.hair(x, cy, x + size, cy, 0.16) }
    for (let i = 0; i < n; i++) { const j = i0 + Math.round((i / n) * N), l = au.L[j] ?? 0, r = au.R[j] ?? 0, a = o.rotate ? (l - r) * 0.707 : l, b = o.rotate ? (l + r) * 0.707 : r; p[i * 2] = a; p[i * 2 + 1] = b; pk = Math.max(pk, Math.hypot(a, b)) }
    const g = (size * 0.44) / pk; for (let i = 0; i < n; i++) { p[i * 2] = cx + p[i * 2] * g; p[i * 2 + 1] = cy - p[i * 2 + 1] * g }
    if (o.line) this.poly(p, TONE.mid); else { this.ink(0.85); c.beginPath(); for (let i = 0; i < n * 2; i += 2) c.rect(p[i], p[i + 1], 1.6, 1.6); c.fill() }
    this.dot(p[n * 2 - 2], p[n * 2 - 1], 6)
  }
  /** Spectrum of the current instant (64 log bands) with a falling peak line. */
  spectrum(x: number, y: number, w: number, h: number, o: { frame?: boolean; bands?: number } = {}) {
    const f = this.f, au = f.audio, n = o.bands ?? Math.min(BANDS, Math.floor(w / 5)), at = (b: number, t: number) => { const i = clamp(Math.round(t * au.nFeat / Math.max(au.dur, 1e-6)), 0, au.nFeat - 1); return clamp(au.feats[i * STRIDE + FEATS.length + Math.floor((b / n) * BANDS)] ?? 0) }
    if (o.frame !== false) this.frame(x, y, w, h)
    this.bars(x + 4, y + 4, w - 8, h - 8, Array.from({ length: n }, (_, b) => at(b, f.t)), { max: 1 })
    const p: number[] = []; for (let b = 0; b < n; b++) { let m = 0; for (let k = 0; k < 5; k++) m = Math.max(m, at(b, f.t - k * 0.06) - k * 0.03); p.push(x + 4 + ((b + 0.5) / n) * (w - 8), y + h - 4 - m * (h - 8)) } this.poly(p, TONE.lo)
  }
  /** Bars from an array. Signed values grow both ways from a centre line. */
  bars(x: number, y: number, w: number, h: number, v: ArrayLike<number>, o: { max?: number; signed?: boolean; alpha?: number } = {}) {
    let m = 1e-6, neg = o.signed ?? false; for (let i = 0; i < v.length; i++) { m = Math.max(m, Math.abs(v[i])); if (v[i] < 0) neg = true } m = o.max ?? m
    const st = w / v.length, bw = Math.max(1, st - Math.max(1, st * 0.3)), base = neg ? y + h / 2 : y + h, s = neg ? h / 2 : h; this.ink(o.alpha ?? 1)
    for (let i = 0; i < v.length; i++) { const k = clamp(v[i] / m, -1, 1) * s, a = this.snap(x + i * st), top = this.snap(base - Math.max(k, 0)); this.c.fillRect(a, top, this.snap(bw) || this.hw, Math.max(this.hw, this.snap(Math.abs(k)))) }
    if (neg) this.hair(x, base, x + w, base, TONE.lo)
  }
  /** Curve of a param, audio feature or function around now: past bright, dot, a glimpse of the future dim. */
  graph(x: number, y: number, w: number, h: number, curve: Curve, o: { label?: string | false; /** seconds visible. Default 3 */ window?: number; /** position of now, 0..1. Default 0.7 */ now?: number; min?: number; max?: number; digits?: number; size?: number } = {}) {
    const f = this.f, win = o.window ?? 3, k = o.now ?? 0.7, size = o.size ?? 15, r = range(f, curve), lo = o.min ?? r[0], hi = o.max ?? r[1], v = sample(f, curve), label = o.label ?? (typeof curve === 'string' ? curve : 'f')
    if (label !== false) { this.text(label, x, y + size * 0.75, { size, alpha: TONE.mid }); this.text(this.num(v, o.digits), x + w, y + size * 0.75, { size, align: 'right' }); y += size * 1.3; h -= size * 1.3 }
    const st = Math.max(1, Math.round((win * f.fps * 3) / w)), n0 = Math.ceil((f.t - k * win) * f.fps / st), n1 = Math.floor((f.t + (1 - k) * win) * f.fps / st), past: number[] = [], fut: number[] = [], Y = (q: number) => y + h - clamp((q - lo) / (hi - lo)) * h
    // samples sit on the frame grid, so the curve slides without shimmering
    for (let i = n0; i <= n1; i++) { const t = i * st / f.fps; if (t < 0 || t > f.dur || Math.abs(t - f.t) < 1e-6) continue; const d = t < f.t ? past : fut; d.push(x + ((t - f.t) / win + k) * w, Y(sample(f, curve, t))) }
    past.push(x + k * w, Y(v)); fut.unshift(x + k * w, Y(v)); this.hair(x, y + h, x + w, y + h, TONE.lo)
    this.poly(fut, TONE.lo); this.poly(past, 1); this.dot(x + k * w, Y(v), 5)
  }
  /** Column of `[name, value, brightness?]`. A row is bright while its param moves, dim at rest. Default rows: time, frame, every param. Returns the next y. */
  table(rows: [string, (number | string | number[])?, (number | boolean)?][] | undefined, x: number, y: number, o: LinesOpts & { /** distance from names to values. Default: longest name + 3 */ gap?: number; /** right-align values at this width */ w?: number; digits?: number } = {}) {
    const f = this.f, size = o.size ?? 18, lead = o.lead ?? size * 1.4
    rows ??= [['time', f.t.toFixed(2), 1], ['frame', String(f.n), 1], ['', '', 1], ...Object.keys(f.P).map(k => [k, f.P[k]] as [string, any])]
    const gap = o.gap ?? (Math.max(...rows.map(r => r[0].length)) + 3) * size / 2
    rows.forEach(([k, v, on], i) => {
      const val = v ?? (k in f.P ? f.P[k] : ''), m = on === undefined ? (k in f.P ? activity(f, k) : 1) : +on, a = lerp(TONE.lo, 1, clamp(m)) * (o.alpha ?? 1), yy = y + i * lead, s = typeof val === 'string' ? val : this.num(val, o.digits)
      this.text(k, x, yy, { size, alpha: Math.min(a, TONE.mid + 0.2) }); this.text(s, o.w ? x + o.w : x + gap, yy, { size, alpha: a, align: o.w ? 'right' : 'left' })
    })
    return y + rows.length * lead
  }
  /** Numbers in brackets. Default: the camera's basis and position. */
  matrix(x: number, y: number, m?: number[][], o: LinesOpts & { digits?: number } = {}) {
    const c = this.f.cam, size = o.size ?? 16, lead = o.lead ?? size * 1.4, d = o.digits ?? 2; m ??= [0, 1, 2].map(i => [c.right[i], c.up[i], c.fwd[i], c.eye[i]])
    const cell = m.map(r => r.map(v => (v < -0.005 ? '' : ' ') + fix(v, d))), cols = cell[0].map((_, j) => Math.max(...cell.map(r => r[j].length))), w = cols.reduce((a, b) => a + b + 1, 0) * size / 2 + size / 2, h = m.length * lead, t = y - size
    cell.forEach((r, i) => this.text(r.map((s, j) => s.padEnd(cols[j])).join(' '), x + size * 0.3, y + i * lead, { ...o, size }))
    for (const [q, s] of [[x - 4, 1], [x + w, -1]]) { this.hair(q, t, q, t + h, TONE.mid); this.hair(q, t, q + s * 6, t, TONE.mid); this.hair(q, t + h, q + s * 6, t + h, TONE.mid) }
    return { x: x - 4, y: t, w: w + 4, h }
  }
  /** Camera orientation: three axes and stacked orbit rings, in a `size` square. */
  gizmo(x: number, y: number, size = 72, o: { rings?: number } = {}) {
    const c = this.f.cam, r = size * 0.42, cx = x + size / 2, cy = y + size / 2, n = o.rings ?? 3, P = (a: number, b: number, d: number): [number, number] => [cx + (a * c.right[0] + b * c.right[1] + d * c.right[2]) * r, cy - (a * c.up[0] + b * c.up[1] + d * c.up[2]) * r]
    for (let i = 0; i < n; i++) { const h = n > 1 ? (i / (n - 1) - 0.5) * 0.6 : 0, p: number[] = []; for (let k = 0; k <= 40; k++) { const a = (k / 40) * Math.PI * 2; p.push(...P(Math.cos(a) * 0.8, h, Math.sin(a) * 0.8)) } this.poly(p, TONE.mid) }
    ;[[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach(([a, b, d], i) => { const [ex, ey] = P(a * 1.15, b * 1.15, d * 1.15); this.poly([cx, cy, ex, ey], i === 2 ? TONE.mid : 1, i === 2 ? 1 : 2.4) })
  }
  /** Distribution as thin horizontal lines. Values: an array of samples, or a curve (its distribution over the whole scene, current bin bright). */
  histogram(x: number, y: number, w: number, h: number, values: ArrayLike<number> | Curve, o: { bins?: number; min?: number; max?: number } = {}) {
    const f = this.f, n = o.bins ?? Math.floor(h / 5), isC = typeof values === 'string' || typeof values === 'function', v = isC ? Array.from({ length: 400 }, (_, i) => sample(f, values as Curve, (i / 400) * f.dur)) : (values as ArrayLike<number>), b = new Float32Array(n)
    let lo = o.min ?? Infinity, hi = o.max ?? -Infinity; for (let i = 0; i < v.length; i++) { if (o.min === undefined) lo = Math.min(lo, v[i]); if (o.max === undefined) hi = Math.max(hi, v[i]) }
    const bin = (q: number) => clamp(Math.floor(((q - lo) / (hi - lo || 1)) * n), 0, n - 1); for (let i = 0; i < v.length; i++) b[bin(v[i])]++
    const m = Math.max(...b), cur = isC ? bin(sample(f, values as Curve)) : -1; this.hair(x, y, x, y + h, TONE.lo)
    for (let i = 0; i < n; i++) { const q = y + h - ((i + 0.5) / n) * h, on = i === cur; this.hair(x, q, x + Math.max(2, Math.sqrt(b[i] / m) * w), q, on || !isC ? 1 : TONE.mid, on ? 3 : 1) }
  }
  /** Scrolling list of the latest events, newest at the bottom, with their time (or screen position if they have `pos`). */
  log(x: number, y: number, o: LinesOpts & EventOpts & { rows?: number; /** total width; the second column is right-aligned to it. Default 26 characters */ w?: number } = {}) {
    const f = this.f, size = o.size ?? 17, lead = o.lead ?? size * 1.4, rows = o.rows ?? 12, w = o.w ?? 13 * size, ev = this.events(o.names), i1 = after(ev, f.t + 1e-6), i0 = Math.max(0, i1 - rows)
    for (let i = i0; i < i1; i++) {
      const e = ev[i], yy = y + (i - i0) * lead, hot = clamp(1.5 - (f.t - e.t) / 0.4), p = e.pos ? this.at(e.pos) : null, a = Math.max(hot, i1 - i < 4 ? TONE.mid : lerp(TONE.lo, TONE.mid, (i - i0) / rows)), r = p ? `${pad3(p[0])} ${pad3(p[1])}` : e.t.toFixed(2)
      const room = Math.floor((w * 2) / size) - r.length - 1
      this.text(eventText(e).slice(0, room), x, yy, { size, alpha: a }); this.text(r, x + w, yy, { size, alpha: Math.min(a, 0.8), align: 'right' })
    }
  }

  // ─── presets ───────────────────────────────────────────────────────────────
  /** Full dashboard: annotated picture, live code wired to it, scopes, timeline. Use with `stage: split()`. Every part accepts options or false. */
  instrument(o: presets.InstrumentOpts = {}) { return presets.instrument(this, o) }
  /** One caption block and nothing else. */
  minimal(o: presets.MinimalOpts = {}) { return presets.minimal(this, o) }
  /** Picture and its source, nothing else. Below in portrait, at the right in landscape. Use with `stage: split('auto', 0.7)`. */
  codeBelow(o: presets.CodeBelowOpts = {}) { return presets.codeBelow(this, o) }
}

const WEIGHT: Record<TokKind, number> = { 0: 400, 1: 400, 2: 500, 3: 400, 4: 400, 5: 500 }
const ALPHA: Record<TokKind, number> = { 0: 0.86, 1: TONE.mid, 2: 1, 3: 0.7, 4: 0.42, 5: 1 }
const lum = new Map<string, boolean>()
const light = (css: string) => { let v = lum.get(css); if (v === undefined) { const n = css[0] === '#' ? [...(css.length < 6 ? css.slice(1).replace(/./g, '$&$&') : css.slice(1)).matchAll(/../g)].map(m => parseInt(m[0], 16)) : (css.match(/[\d.]+/g) ?? [255, 255, 255]).map(Number); if (lum.size > 500) lum.clear(); lum.set(css, (v = n[0] * 0.3 + n[1] * 0.6 + n[2] * 0.1 > 127)) } return v }
const pad3 = (v: number) => String(Math.round(clamp(v, -99, 9999))).padStart(3, '0')
const matches = (s: string, m: string | RegExp) => (typeof m === 'string' ? s.includes(m) : new RegExp(m.source, m.flags.replace('g', '')).test(s))
/** 1, 2 or 5 × 10ⁿ just above x */
const nice = (x: number) => { const p = 10 ** Math.floor(Math.log10(x)), m = x / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p }
const res = new Map<string, RegExp>()
const liveRe = (keys: string[]) => { const k = keys.join('|'); let r = res.get(k); if (!r) { if (res.size > 40) res.clear(); res.set(k, (r = new RegExp(`(?<![\\w$.])(?:${[...keys].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w$])`, 'g'))) } return r }
