// Formulas as in a printed book, from a small part of TeX. Boxes are measured once per string; only the ink depends on the frame.
import { clamp } from '../signal.ts'
import type { Hud } from '../hud.ts'

export interface MathOpts {
  /** px of the letters. Default 40 */ size?: number
  align?: 'left' | 'center' | 'right'; alpha?: number
  /** written from left to right, 0..1 */ k?: number
  /** paper around the strokes, 0..1: to stay legible over a picture */ halo?: number
}
/** ascent and descent around the baseline */
interface MBox { w: number; a: number; d: number; draw(x: number, y: number, alpha: number): void; op?: boolean }

const SYM: Record<string, string> = Object.fromEntries('alpha α beta β gamma γ delta δ epsilon ε varepsilon ε varphi φ zeta ζ eta η theta θ kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ sigma σ tau τ phi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Sigma Σ Phi Φ Psi Ψ Omega Ω partial ∂ nabla ∇ infty ∞ cdot ⋅ times × to → mapsto ↦ propto ∝ approx ≈ in ∈ le ≤ ge ≥ ne ≠ pm ± langle ⟨ rangle ⟩ sum ∑ int ∫ prod ∏ hbar ℏ ell ℓ circ ∘ forall ∀ dots … cdots ⋯ otimes ⊗ oplus ⊕ mid ∣ sim ∼ equiv ≡ ast ∗ prime ′ Vert ∥ Re ℜ Im ℑ'.split(' ').reduce<[string, string][]>((o, s, i, all) => (i % 2 ? o : [...o, [s, all[i + 1]]]), []))
const WORDS = new Set(['sin', 'cos', 'tan', 'exp', 'log', 'ln', 'min', 'max', 'arg', 'det', 'mod', 'sinh', 'cosh', 'lim', 'div', 'rot'])
const REL = /[=<>→↦∝≈∈≤≥≠≡∼]/, BIN = /[+−×±⋅∗⊗⊕∘]/

/** tokens: `\name`, one character, or a group */
type Tok = string | Tok[]
function read(s: string): Tok[] {
  let i = 0
  const group = (end: string): Tok[] => { const o: Tok[] = []; while (i < s.length) { const c = s[i]; if (c === end) { i++; return o } i++
    if (c === '{') o.push(group('}')); else if (c === '\\') { const m = /^([a-zA-Z]+|.)/.exec(s.slice(i)); const n = m?.[0] ?? ''; i += n.length; if (n === 'live' || n === 'text') { const a = s.indexOf('{', i), b = s.indexOf('}', a); o.push(`\\${n}`, s.slice(a + 1, b)); i = b + 1 } else if (n !== 'left' && n !== 'right') o.push(`\\${n}`) } else if (c !== ' ') o.push(c) } return o }
  return group('')
}

export function math(h: Hud, tex: string, x: number, y: number, o: MathOpts = {}): { x: number; y: number; w: number; h: number } {
  const c = h.c, S = o.size ?? 40, ink = (a: number, paper = false) => { c.globalAlpha = clamp(a * h.alpha); c.fillStyle = c.strokeStyle = paper ? h.bg : h.fg }
  const glyph = (s: string, face: 'Main' | 'Italic' | 'Big', px: number): MBox => { const font = `${px}px "Moon Math ${face}"`; c.font = font; const m = c.measureText(s), tall = m.actualBoundingBoxAscent, deep = m.actualBoundingBoxDescent
    return { w: m.width, a: Math.max(tall, px * .1), d: Math.max(deep, 0), draw(X, Y, al) { c.font = font; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; if (o.halo) { ink(al * o.halo, true); c.lineWidth = S * .22; c.lineJoin = 'round'; c.strokeText(s, X, Y) } ink(al); c.fillText(s, X, Y) } } }
  const row = (l: MBox[]): MBox => ({ w: l.reduce((s, b) => s + b.w, 0), a: Math.max(0, ...l.map(b => b.a)), d: Math.max(0, ...l.map(b => b.d)), draw(X, Y, al) { for (const b of l) { b.draw(X, Y, al); X += b.w } } })
  const space = (w: number): MBox => ({ w, a: 0, d: 0, draw() {} })
  const rule = (X: number, Y: number, w: number, al: number, px: number) => { ink(al); c.fillRect(X, Y - px * .022, w, Math.max(px * .044, 1)) }
  /** a bracket as tall as what it holds */
  const fence = (s: string, a: number, d: number, px: number): MBox => { const g = glyph(s, 'Main', px), k = Math.max(1, (a + d) / (px * 1.0)); return k < 1.15 ? g : { w: g.w * 1.05, a, d, draw(X, Y, al) { c.save(); c.translate(X, Y - (a - d) / 2); c.scale(1.05, k); g.draw(0, px * .25, al); c.restore() } } }
  const list = (T: Tok[], px: number): MBox => {
    const out: MBox[] = []; let i = 0, rel = true                                     // rel: a sign here belongs to what follows
    const arg = () => { const t = T[i++]; return t === undefined ? [] : Array.isArray(t) ? t : [t] }
    const faded = (b: MBox, k: number): MBox => ({ ...b, draw: (X, Y, al) => b.draw(X, Y, al * k) })
    const sign = (g: string) => { const s = REL.test(g) ? .28 : BIN.test(g) && !rel ? .2 : 0; return i < T.length ? s : 0 }
    const push = (b: MBox) => { // with what hangs from it
      let up: Tok[] | null = null, low: Tok[] | null = null
      while (T[i] === '^' || T[i] === '_') { const t = T[i++]; if (t === '^') up = arg(); else low = arg() }
      if (up || low) { const q = px * (b.op ? .62 : .7), u = up && list(up, q), l = low && list(low, q), B = b
        if (B.op) { const w = Math.max(B.w, u?.w ?? 0, l?.w ?? 0), g = px * .14; b = { w: w + px * .06, a: B.a + (u ? u.a + u.d + g : 0), d: B.d + (l ? l.a + l.d + g : 0), draw(X, Y, al) { B.draw(X + (w - B.w) / 2, Y, al); u?.draw(X + (w - u.w) / 2, Y - B.a - g - u.d, al); l?.draw(X + (w - l.w) / 2, Y + B.d + g + l.a, al) } } }
        else { const ry = Math.max(px * .38, B.a - px * .3), ly = Math.max(px * .2, B.d + px * .06); b = { w: B.w + Math.max(u?.w ?? 0, l?.w ?? 0) + px * .05, a: Math.max(B.a, u ? ry + u.a : 0), d: Math.max(B.d, l ? ly + l.d : 0), draw(X, Y, al) { B.draw(X, Y, al); u?.draw(X + B.w + px * .03, Y - ry, al); l?.draw(X + B.w, Y + ly, al) } } } }
      out.push(b); rel = false }
    while (i < T.length) {
      const t = T[i++]
      if (Array.isArray(t)) { push(list(t, px)); continue }
      if (t[0] !== '\\') {
        const g = t === '-' ? '−' : t
        if (g === '(' || g === '[' || g === '|') { // up to its partner, as tall as the inside
          const e = g === '(' ? ')' : g === '[' ? ']' : '|'; let n = 1, j = i; for (; j < T.length; j++) { if (T[j] === g && g !== '|') n++; else if (T[j] === e && !--n) break }
          if (j < T.length) { const b = list(T.slice(i, j), px); i = j + 1; push(row([fence(g, b.a, b.d, px), b, fence(e, b.a, b.d, px)])); continue } }
        const sp = sign(g); if (sp && out.length) out.push(space(px * sp)); push(glyph(g, /[a-zA-Z]/.test(g) ? 'Italic' : 'Main', px)); if (sp) out.push(space(px * sp)); if (g === ',') out.push(space(px * .18)); rel = REL.test(g) || g === ','; continue
      }
      const n = t.slice(1)
      if (n === 'frac') { const a = list(arg(), px * .84), b = list(arg(), px * .84), w = Math.max(a.w, b.w) + px * .16, ax = px * .25, g = px * .16; push({ w: w + px * .1, a: ax + g + a.d + a.a, d: b.a + b.d + g - ax, draw(X, Y, al) { a.draw(X + px * .05 + (w - a.w) / 2, Y - ax - g - a.d, al); b.draw(X + px * .05 + (w - b.w) / 2, Y - ax + g + b.a, al); rule(X + px * .05, Y - ax, w, al, px) } }) }
      else if (n === 'sqrt') { const b = list(arg(), px), g = px * .14, s = px * .55; push({ w: b.w + s + px * .1, a: b.a + g, d: b.d, draw(X, Y, al) { b.draw(X + s, Y, al); ink(al); c.lineWidth = Math.max(px * .044, 1); c.lineJoin = 'miter'; c.beginPath(); c.moveTo(X + px * .06, Y - px * .22); c.lineTo(X + px * .18, Y - px * .3); c.lineTo(X + px * .34, Y + b.d); c.lineTo(X + px * .5, Y - b.a - g); c.lineTo(X + s + b.w + px * .06, Y - b.a - g); c.stroke() } }) }
      else if (n === 'mat') { const R: Tok[][][] = [[[]]]; for (const q of arg()) { if (q === '\\\\') R.push([[]]); else if (q === '&') R.at(-1)!.push([]); else R.at(-1)!.at(-1)!.push(q) }
        const B = R.map(r => r.map(q => list(q, px * .92))), W = B[0].map((_, j) => Math.max(...B.map(r => r[j]?.w ?? 0))), gx = px * .7, L = px * 1.32, H = L * B.length, w = W.reduce((a, b) => a + b + gx, -gx), a = H / 2 + px * .25, d = H / 2 - px * .25, l = fence('[', a, d, px), r = fence(']', a, d, px)
        push({ w: w + l.w + r.w + px * .2, a, d, draw(X, Y, al) { l.draw(X, Y, al); r.draw(X + l.w + w + px * .2, Y, al); B.forEach((q, k) => { let u = X + l.w + px * .1; q.forEach((b, j) => { b.draw(u + (W[j] - b.w) / 2, Y - a + L * (k + .72), al); u += W[j] + gx }) }) } }) }
      else if (n === 'live') { const s = T[i++] as string, q = px * .86, w = h.width(s, q); push({ w: w + q * .36, a: q * .8, d: q * .28, draw(X, Y, al) { h.chip(s, X + q * .18, Y, { size: q, alpha: al }) } }) }
      else if (n === 'text') { const s = T[i++] as string, q = px * .8; push({ w: h.width(s, q), a: q * .7, d: q * .2, draw(X, Y, al) { h.text(s, X, Y, { size: q, alpha: al, halo: o.halo }) } }) }
      else if (n === 'dim') { const b = list(arg(), px); push(faded(b, .4)) }
      else if (n === 'on') { const k = Number(arg().join('')); push(faded(list(arg(), px), .28 + .72 * clamp(k))) }
      else if (n === 'vec' || n === 'hat' || n === 'bar' || n === 'dot' || n === 'ddot') { const b = list(arg(), px), g = px * .1; push({ ...b, a: b.a + px * .22, draw(X, Y, al) { b.draw(X, Y, al); const m = X + b.w / 2 + px * .04, v = Y - b.a - g, r = n === 'bar' ? b.w / 2 : px * .16; ink(al); c.lineWidth = Math.max(px * .044, 1); c.beginPath(); if (n.endsWith('dot')) { for (const e of n === 'dot' ? [0] : [-1, 1]) { c.beginPath(); c.arc(m + e * px * .1, v - px * .02, px * .055, 0, 7); c.fill() } return } if (n === 'hat') { c.moveTo(m - r, v); c.lineTo(m, v - r * .7); c.lineTo(m + r, v) } else { c.moveTo(m - r, v); c.lineTo(m + r, v); if (n === 'vec') { c.moveTo(m + r * .5, v - r * .4); c.lineTo(m + r, v); c.lineTo(m + r * .5, v + r * .4) } } c.stroke() } }) }
      else if (n === 'quad') out.push(space(px)); else if (n === ',') out.push(space(px * .17)); else if (n === ';') out.push(space(px * .34)); else if (n === '!') out.push(space(-px * .12))
      else if (n === '{' || n === '}') push(glyph(n, 'Main', px))
      else if (WORDS.has(n)) { const s = out.length ? .14 : 0; out.push(space(px * s)); const b = glyph(n, 'Main', px); push(n === 'lim' || n === 'max' || n === 'min' || n === 'arg' ? { ...b, op: true } : b); if (T[i] !== '(' && T[i] !== '[') out.push(space(px * .14)) }
      else { const s = SYM[n]; if (!s) throw new Error(`h.math: \\${n} is not known here`)
        if (/[∑∏∫]/.test(s)) { const b = glyph(s, 'Big', px), up = px * .25 + (b.d - b.a) / 2; push({ w: b.w + px * (s === '∫' ? .16 : .08), a: b.a + up, d: b.d - up, draw: (X, Y, al) => b.draw(X, Y - up, al), op: s !== '∫' }); if (s !== '∫') out.push(space(px * .08)) }
        else { const sp = sign(s); if (sp && out.length) out.push(space(px * sp)); push(glyph(s, /[α-ω∂]/.test(s) ? 'Italic' : 'Main', px)); if (sp) out.push(space(px * sp)) } rel = REL.test(s); continue }
    }
    return row(out)
  }
  c.save(); const b = list(read(tex), S), X = o.align === 'center' ? x - b.w / 2 : o.align === 'right' ? x - b.w : x, k = o.k ?? 1, r = { x: X, y: y - b.a, w: b.w, h: b.a + b.d }
  if (k > 0) { if (k < 1) { c.beginPath(); c.rect(X - S, y - b.a - S, S + b.w * k, b.a + b.d + S * 2); c.clip() } b.draw(X, y, o.alpha ?? 1) }
  c.restore(); c.globalAlpha = 1; return r
}

export interface PlotOpts {
  /** what the axes span */ x?: [number, number]; y?: [number, number]
  /** drawn up to here, 0..1 */ k?: number; /** a dot riding the curve, at this x */ at?: number
  /** names of the axes */ xl?: string; yl?: string; fill?: boolean; alpha?: number; size?: number; width?: number; axes?: boolean; steps?: number
}
/** a function of x, or points [x, y, x, y …], on two axes; returns where (x, y) falls */
export function plot(h: Hud, x: number, y: number, w: number, H: number, f: ((x: number) => number) | ArrayLike<number>, o: PlotOpts = {}): (x: number, y: number) => [number, number] {
  const p: number[] = [], n = o.steps ?? 160, X = o.x ?? [0, 1]; if (typeof f === 'function') for (let i = 0; i <= n; i++) { const u = X[0] + (X[1] - X[0]) * i / n; p.push(u, f(u)) } else for (let i = 0; i < f.length; i++) p.push(f[i])
  let Y = o.y; if (!Y) { let a = Infinity, b = -Infinity; for (let i = 1; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]) } Y = b > a ? [a, b] : [a - 1, a + 1] }
  const to = (u: number, v: number): [number, number] => [x + (u - X[0]) / (X[1] - X[0]) * w, y + H - (v - Y![0]) / (Y![1] - Y![0]) * H], s = o.size ?? 20, end = X[0] + (X[1] - X[0]) * (o.k ?? 1), q: number[] = []
  if (o.axes !== false) { h.hair(x, y, x, y + H, .5); h.hair(x, y + H, x + w, y + H, .5); if (o.xl) h.text(o.xl, x + w, y + H + s * 1.2, { size: s, align: 'right', alpha: .6 }); if (o.yl) h.text(o.yl, x, y - s * .5, { size: s, alpha: .6 }) }
  for (let i = 0; i < p.length; i += 2) if (p[i] <= end) q.push(...to(p[i], Math.max(Y[0], Math.min(Y[1], p[i + 1]))))
  if (o.fill && q.length > 3) h.fade(.22, () => { const c = h.c; c.globalAlpha = clamp(h.alpha); c.fillStyle = h.fg; c.beginPath(); c.moveTo(q[0], y + H); for (let i = 0; i < q.length; i += 2) c.lineTo(q[i], q[i + 1]); c.lineTo(q[q.length - 2], y + H); c.fill(); c.globalAlpha = 1 })
  h.poly(q, o.alpha ?? 1, o.width ?? 1.6)
  if (o.at !== undefined && p.length > 3) { let i = 0; while (i < p.length - 4 && p[i + 2] < o.at) i += 2; const k = clamp((o.at - p[i]) / (p[i + 2] - p[i] || 1)); const [a, b] = to(o.at, p[i + 1] + (p[i + 3] - p[i + 1]) * k); h.dot(a, b, 10) }
  return to
}
