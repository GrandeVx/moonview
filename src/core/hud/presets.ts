// Whole-frame compositions built only from public Hud helpers. Read them as examples.
import type { Hud, CodeOpts, CodeRow, CodeView, BoxOpts, RulerOpts, TimelineOpts, TextOpts, Pt } from '../hud.ts'
import type { Curve } from './data.ts'
import type { Rect, SplitKind } from './layout.ts'
import { range } from './data.ts'
import { clamp } from '../signal.ts'

export interface MinimalOpts extends TextOpts {
  /** default: the scene's title */ title?: string
  /** default: `t = 4.75` */ sub?: string | string[]
  x?: number; y?: number
  /** type the title in from this second */ typeFrom?: number
}
export interface CodeBelowOpts extends CodeOpts { /** panel side. Default: from the scene's stage */ kind?: SplitKind; /** picture fraction when the scene has no split stage. Default 0.7 */ fraction?: number; /** paint the panel's background. Default true */ fill?: boolean }
type RulerSpec = (RulerOpts & { curve?: undefined }) | { curve: Curve; label?: string; digits?: number }
export interface InstrumentOpts {
  /** caption top-left. Default none */ title?: string; sub?: string | string[]
  /** tracked layers to box. Default: all of them, the largest one labelled */ box?: string[] | string | false; boxOpts?: BoxOpts
  /** label chip and confidence of the main box */ label?: string; conf?: number
  /** scales on the picture's edges. A curve name or a full ruler spec. Default: first param (or rms) and zoom */ left?: string | RulerSpec | false; right?: string | RulerSpec | false
  /** event ribbon on top */ ribbon?: boolean; gizmo?: boolean
  /** event words over the picture. Default: when the scene has audio */ labels?: boolean
  /** world points to mark. Default: the origin */ markers?: Pt[] | false
  code?: CodeOpts | false
  /** wires from picture to code. Default: up to 4, to highlighted and live lines. Or explicit [point, line|substring] pairs */ links?: number | [Pt, number | string | RegExp][]
  log?: boolean
  /** middle row: scopes when there is audio, param graphs otherwise */ scopes?: boolean
  /** names or [name, value] rows of the readout. Default: features and params */ table?: (string | [string, number | string])[] | false
  /** curves to plot in silent scenes */ graphs?: Curve[]
  timeline?: TimelineOpts | false
  /** 'dark'/'light' keeps the panel fixed while the picture inverts. Default 'auto' */ panel?: 'auto' | 'dark' | 'light'
}

export function minimal(h: Hud, o: MinimalOpts) {
  const x = o.x ?? 84, y = o.y ?? h.captionY, title = o.title ?? sceneTitle(h.f.source), sub = o.sub ?? `t = ${h.f.t.toFixed(2)}`
  if (o.typeFrom !== undefined) { if (h.type(title, x, y, { ...o, size: o.size ?? 27, from: o.typeFrom })) h.equation('', sub, x, y, o) }
  else h.equation(title, sub, x, y, o)
}
const sceneTitle = (s: string) => s.match(/\btitle\s*:\s*(['"`])(.*?)\1/)?.[2] ?? ''

export function codeBelow(h: Hud, o: CodeBelowOpts): CodeView {
  const own = h.f.stage[2] < 0.98 || h.f.stage[3] < 0.98, l = h.layout(o.kind, own && !o.kind && o.fraction === undefined ? {} : { size: o.fraction ?? 0.7 })
  if (o.fill !== false) h.rect(l.panel.x, l.panel.y, l.panel.w, l.panel.h, 1, true)
  const size = o.size ?? Math.round(clamp(l.code.w / 32, 20, 30)), below = l.kind === 'below' || l.kind === 'above'
  const r = below ? { x: l.code.x, y: l.panel.y + 14, w: l.code.w, h: l.panel.h - (h.H > h.W * 1.5 ? 84 : 48) } : l.code
  return h.code(r.x, r.y, r.w, r.h, { size, lead: size * 1.42, ...o })
}

export function instrument(h: Hud, o: InstrumentOpts): { code: CodeView | null; pic: Rect; panel: Rect } {
  const { f } = h, { kind, pic, panel } = h.layout(), below = kind === 'below' || kind === 'above', sound = !f.audio.silent, P = Object.keys(f.P)
  // ── picture ──
  const names = o.box === false ? [] : [o.box ?? Object.keys(f.boxes)].flat(), boxes = names.map(n => ({ n, b: h.boxOf(n) })).filter(q => q.b).sort((a, b) => b.b!.w * b.b!.h - a.b!.w * a.b!.h)
  // the box and its chip start below the caption
  const top = pic.y + (o.ribbon === false ? 24 : 118), head = o.title || o.sub ? 74 + 28 * [o.sub ?? []].flat().length : 30, clip = (n: string) => { const b = h.boxOf(n, 14)!; return [Math.max(b.x0, pic.x + 84), Math.max(b.y0, top + head), Math.min(b.x1, pic.x + pic.w - 96), Math.min(b.y1, pic.y + pic.h - 30)] }
  const main = boxes[0]
  boxes.slice(1).forEach(q => h.box(clip(q.n), { label: q.n, size: 16, alpha: 0.3, ...o.boxOpts }))
  const B = main ? h.box(clip(main.n), { label: o.label ?? main.n, conf: o.conf, ticks: true, coords: true, ...o.boxOpts }) : null
  const marks = o.markers === false ? [] : (o.markers ?? [f.cam ? [0, 0, 0] : []]).map((p, i) => h.marker(p, { kind: i ? 'cross' : 'ring', label: undefined }))
  const M = marks[0]
  if (B && M && M[0] > B.x0 && M[0] < B.x1 && M[1] > B.y0 && M[1] < B.y1) { h.hair(B.x0, M[1], M[0] - 22, M[1], 0.3); h.hair(M[0] + 22, M[1], B.x1, M[1], 0.3); h.dot(B.x0, M[1]) }
  if (o.labels ?? sound) h.eventLabels({ area: B ? { x: B.x0 + 20, y: B.cy + B.h * 0.12, w: Math.max(200, B.w - 40), h: Math.max(60, B.h * 0.34) } : undefined })
  if (o.ribbon !== false) h.ticks({ window: pic.w / 270 })
  if (o.gizmo !== false) h.gizmo(pic.x + pic.w - 84 - 70, top + 4, 84)
  if (o.title || o.sub) h.equation(o.title ?? '', o.sub ?? [], pic.x + 84, top + 24, { size: 24 })
  const ruler = (edge: 'left' | 'right', s: InstrumentOpts['left'], d: RulerSpec | null) => {
    if (s === false) return
    const q = typeof s === 'string' ? { curve: s } : s ?? d; if (!q) return
    const a = { from: pic.y + pic.h * 0.27, to: pic.y + pic.h * 0.78 }
    if (q.curve === undefined) h.ruler(edge, { ...a, ...q })
    else { const [lo, hi] = range(f, q.curve), c = q.curve, v = typeof c === 'function' ? c(f) : c in f.P ? +[f.P[c]].flat()[0] : f.feat(c); h.ruler(edge, { ...a, value: v, span: (hi - lo) * 0.8, label: q.label ?? (typeof c === 'string' ? c : ''), digits: q.digits }) }
  }
  const zoom = f.cam.focal * f.cam.pxScale / f.cam.dist / f.px
  ruler('left', o.left, P.length ? { curve: P[0] } : sound ? { curve: 'rms' } : null)
  ruler('right', o.right, { value: zoom, span: 400, label: 'zoom', digits: 0 })

  // ── panel ──
  let view: CodeView | null = null
  let wires = () => {}
  const draw = () => {
    h.rect(panel.x, panel.y, panel.w, panel.h, 1, true)
    if (kind === 'below') h.hair(panel.x, panel.y, panel.x + panel.w, panel.y, 0.3); else if (kind === 'above') h.hair(panel.x, panel.y + panel.h, panel.x + panel.w, panel.y + panel.h, 0.3)
    else h.hair(kind === 'right' ? panel.x : panel.x + panel.w, 0, kind === 'right' ? panel.x : panel.x + panel.w, h.H, 0.3)
    const mx = below ? 84 : 48, x = panel.x + mx, w = panel.w - mx * 2, small = panel.h < 600, x1 = x + w; let y0 = panel.y + (below ? 24 : 48), y1 = panel.y + panel.h - (below ? 30 : 48)
    if (o.timeline !== false) {
      const lanes = o.timeline?.lanes ?? P.slice(0, small ? 0 : 3), ev = o.timeline?.events !== false && h.events().length > 0, wv = o.timeline?.wave ?? (small ? 40 : 56), th = (wv ? wv + 10 : 0) + 26 + (ev ? 22 : 0) + lanes.length * (o.timeline?.laneH ?? 16) + (o.timeline?.sections ? 24 : 0)
      h.timeline(x, y1 - th, w, { wave: wv, ...o.timeline, lanes }); y1 -= th + (small ? 16 : 30)
    }
    if (o.scopes !== false && y1 - y0 > 260) {
      const s = Math.round(clamp((y1 - y0) * 0.32, 88, 168)), y = y1 - s, g = 14, tw = 190, rest = w - s - g * 2 - tw - 14
      h.withInk(h.fg, h.bg, () => {
        if (sound) { h.scope(x, y, s); const ww = below ? rest * 0.58 : rest; h.wave(x + s + g, y, ww, s); if (below) h.spectrum(x + s + g + ww + g, y, rest - ww - g, s) }
        else {
          h.frame(x, y, s, s); h.gizmo(x + s * 0.1, y + s * 0.1, s * 0.8, { rings: 5 })
          const gs = o.graphs ?? P.slice(0, 4), nc = gs.length > 2 && below ? 2 : 1, nr = Math.max(1, Math.ceil(gs.length / nc)), gw = (rest - (nc - 1) * 24) / nc, gh = (s - (nr - 1) * 16) / nr
          gs.forEach((c, i) => h.graph(x + s + g + 6 + (i % nc) * (gw + 24), y + Math.floor(i / nc) * (gh + 16), gw - 6, gh, c, { label: typeof c === 'string' ? c : `f${i}` }))
        }
        if (o.table !== false) {
          const lead = 21, n = Math.max(1, Math.floor(s / lead)), feats = sound ? ['rms', 'low', 'mid', 'high'] : [], auto: (string | [string, number | string])[] = [...P.slice(0, Math.max(2, n - feats.length - 2)), ...feats, ['dist', f.cam.dist], ['eye.y', f.cam.eye[1]], ['zoom', zoom.toFixed(0)], ['time', f.t.toFixed(2)], ['n', String(f.n)]]
          const rows = (o.table ?? auto).slice(0, n).map(r => (Array.isArray(r) ? [r[0], r[1], 0.6] : r in f.P ? [r, [f.P[r]].flat()[0]] : [r, f.feat(r), f.feat(r) > 0.02 ? 1 : 0]) as [string, number | string, number?])
          h.table(rows, x1 - tw, y + 14, { size: 17, lead: (s - 14) / Math.max(1, n - 1), w: tw })
        }
      })
      y1 = y - (small ? 12 : 28)
    }
    if (o.code === false) return
    const ev = h.events(), hasLog = o.log !== false && ev.length > 0, lw = hasLog ? 168 : 0, lanesW = hasLog ? 74 : 60, size = below ? 20 : 18, r = { x, y: y0, w: w - (hasLog ? lw + (below ? lanesW : 32) : below ? lanesW : 0), h: y1 - y0 }
    const lead = size * 1.42
    view = h.code(r.x, r.y, r.w, r.h, { size, lead, ...o.code })
    if (hasLog) { const ll = lead * 0.85, n = Math.floor(r.h / ll); h.log(x1 - lw, r.y + 16, { size: 16, lead: ll, rows: n, w: lw }) }
    // ── wires ──
    if (o.links === 0) return
    const from: Pt[] = B ? [[B.x1, B.y1], [B.cx, B.y1], M ?? [B.cx, B.cy], [B.x0, M ? M[1] : B.cy]] : M ? [M] : []
    let pairs: [Pt, CodeRow][]
    if (Array.isArray(o.links)) pairs = o.links.map(([p, l]) => [p.length > 2 ? h.at(p) : p, view!.rows.find(q => (typeof l === 'number' ? q.n === l : typeof l === 'string' ? q.text.includes(l) : l.test(q.text)))] as [Pt, CodeRow]).filter(q => q[1])
    else {
      const max = Math.min(from.length, o.links ?? 4), pick = view.rows.filter(q => q.alpha > 0.15 && (q.live || (q.text.trimStart() && ((q.lit > 0.3 && !q.cont) || (main && !q.cont && new RegExp(`\\b${main.n.replace(/\W/g, '.')}\\b`).test(q.text))))))
      // each live line keeps its own point of the picture, so wires don't swap while scrolling
      pairs = pick.slice(-max).map(q => [from[(q.rank >= 0 ? q.rank : q.n) % from.length], q])
    }
    pairs.sort((a, b) => a[1].y - b[1].y)
    wires = () => pairs.forEach(([p, q], i) => {
      const a = 0.56 * clamp(q.alpha)
      if (below) { const lane = r.x + r.w + 14 + i * 11, end = Math.min(q.x1 + 10, r.x + r.w); if (kind === 'below') h.leader(p, [end, q.y], { lane, gate: panel.y, alpha: a, dot: 'both' }) }
      else if (kind === 'right') h.leader(p, [q.x - 8, q.y], { side: true, gate: panel.x, alpha: a })
    })
  }
  const fixed = o.panel === 'dark' ? ['#fff', '#000'] : o.panel === 'light' ? ['#000', '#fff'] : null
  if (!fixed) { draw(); wires() } else {
    // two inks: the wires change colour where they cross into the panel
    h.withInk(fixed[0], fixed[1], draw)
    const clip = (r: Rect) => { h.c.save(); h.c.beginPath(); h.c.rect(r.x, r.y, r.w, r.h); h.c.clip(); wires(); h.c.restore() }
    clip(pic); h.withInk(fixed[0], fixed[1], () => clip(panel))
  }
  return { code: view, pic, panel }
}
