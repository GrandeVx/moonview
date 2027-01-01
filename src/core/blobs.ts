// Blob tracking: which spots of a picture belong together, where they are, and which one is which from frame to frame.
import type { Ctx } from './engine.ts'
import { PostChain } from './engine.ts'
import type { Frame, PostDef, RGB } from './types.ts'
import { MoonError, type RasterProgram } from './gpu.ts'
import { shrink, wantMedia, type Media, type Pixels, type Shot, type Spot, placeOf } from './media.ts'
import { ev, type Sig } from './signal.ts'

export interface FindOpts {
  /** what makes a spot: 'light' (default) · 'dark' · 'motion' what changed since the frame before · 'detail' edges and texture · [r, g, b] this colour, 0..1 */ by?: 'light' | 'dark' | 'motion' | 'detail' | RGB
  /** how much of it, 0..1. Default .5; motion .06, detail .12, a colour .75 */ threshold?: number
  /** compare each place with its surroundings instead of the whole picture: radius, fraction of the short side (try .08). Finds stars in a bright sky, figures in a crowd. The threshold then is the difference, default .12 */ local?: number
  /** smallest and largest area, fractions of the picture (default .0004 and .3) */ min?: number; max?: number
  /** how many at most, the largest first (default 24) */ count?: number
  /** spots closer than this are one, fraction of the short side (default .008) */ join?: number
  /** only spots whose centre is inside this outline: [[x, y], …], fractions of the picture, y down */ within?: number[][]
}
const inside = (P: number[][], x: number, y: number) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if (P[i][1] > y !== P[j][1] > y && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c }
export interface BlobsOpts extends Omit<FindOpts, 'threshold' | 'within'> {
  threshold?: Sig
  /** only spots whose centre is inside this outline: [[x, y], …] in stage units, or a function of the frame */ within?: number[][] | ((f: Frame) => number[][])
  /** look at this named layer instead of the finished picture */ layer?: string
  /** pixels of the short side that are looked at (default 270) */ res?: number
  /** seconds in which position and size settle (default .05; 0 = raw, nervous) */ smooth?: number
  /** a blob that vanishes is remembered this long, seconds (default .2) */ hold?: number
  /** seconds of path kept in `trail` (default 1) */ trail?: number
  /** effects seen only through the boxes: `[onebit()]`, `[mosh()]`, `[grade({…})]` */ inside?: PostDef[]
  /** design px added around each box for `inside` (default 0) */ pad?: number
  /** seconds of preroll before a still, so that identities and trails exist (default .6). A blob met before that has another number than in the film */ memory?: number
}
/** in design px of the frame (HUD coordinates) */
export interface Blob { id: number; /** centre of its weight */ x: number; y: number; /** box: left, top, width, height */ bx: number; by: number; w: number; h: number; /** centre in stage units */ at: [number, number]; /** fraction of the frame it covers */ area: number; /** seconds since it was first seen */ age: number; /** still there in this frame */ live: boolean; /** px per second */ vx: number; vy: number; /** mean colour, 0..1 */ color: RGB; /** [x, y] of the past, oldest first */ trail: [number, number][] }
interface Raw { x: number; y: number; x0: number; y0: number; x1: number; y1: number; area: number; color: RGB }

const DEF = { light: 0.5, dark: 0.5, motion: 0.06, detail: 0.12 }
/** One frame. Coordinates are fractions of the picture, y down. `before` is needed by 'motion'. `labels` (one per pixel, −1 = nothing) says which blob each pixel belongs to. */
export function findBlobs(p: Pixels, o: FindOpts = {}, before?: Pixels): { list: Raw[]; labels: Int32Array } {
  const { width: w, height: h, data: d } = p, n = w * h, by = o.by ?? 'light', v = new Float32Array(n), short = Math.min(w, h), lum = (q: ArrayLike<number>, i: number) => (0.2126 * q[i * 4] + 0.7152 * q[i * 4 + 1] + 0.0722 * q[i * 4 + 2]) / 255
  if (typeof by === 'string' && !(by in DEF)) throw new MoonError(`blobs: by "${by}" is not one of light dark motion detail or a colour [r, g, b]`)
  if (Array.isArray(by)) for (let i = 0; i < n; i++) v[i] = 1 - Math.min(1, Math.hypot(d[i * 4] / 255 - by[0], d[i * 4 + 1] / 255 - by[1], d[i * 4 + 2] / 255 - by[2]))
  else if (by === 'motion') { if (before && before.width === w && before.height === h) for (let i = 0; i < n; i++) v[i] = Math.abs(lum(d, i) - lum(before.data, i)) }
  else if (by === 'detail') for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; v[i] = Math.abs(lum(d, i + 1) - lum(d, i - 1)) + Math.abs(lum(d, i + w) - lum(d, i - w)) }
  else for (let i = 0; i < n; i++) v[i] = by === 'dark' ? 1 - lum(d, i) : lum(d, i)
  if (o.local) { // difference from the mean of a square around, by summed areas
    const r = Math.max(1, Math.round(o.local * short)), W = w + 1, S = new Float64Array(W * (h + 1)); for (let y = 0; y < h; y++) { let s = 0; for (let x = 0; x < w; x++) { s += v[y * w + x]; S[(y + 1) * W + x + 1] = S[y * W + x + 1] + s } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1); v[y * w + x] -= (S[y1 * W + x1] - S[y0 * W + x1] - S[y1 * W + x0] + S[y0 * W + x0]) / ((x1 - x0) * (y1 - y0)) }
  }
  const T = o.threshold ?? (o.local ? 0.12 : Array.isArray(by) ? 0.75 : DEF[by]), g = Math.round((o.join ?? 0.008) * short / 2), on = new Uint8Array(n)
  for (let i = 0; i < n; i++) on[i] = v[i] >= T ? 1 : 0
  let wide = on; if (g > 0) { const a = new Uint8Array(n); wide = new Uint8Array(n); for (let y = 0; y < h; y++) for (let x = 0, c = -1e9; x < w; x++) { if (on[y * w + x]) { for (let k = Math.max(0, x - g, c + 1); k <= Math.min(w - 1, x + g); k++) a[y * w + k] = 1; c = x + g } } for (let x = 0; x < w; x++) for (let y = 0, c = -1e9; y < h; y++) { if (a[y * w + x]) { for (let k = Math.max(0, y - g, c + 1); k <= Math.min(h - 1, y + g); k++) wide[k * w + x] = 1; c = y + g } } }
  // connected parts, a flood from each unseen pixel
  const labels = new Int32Array(n).fill(-1), stack = new Int32Array(n), found: (Raw & { k: number })[] = []; let k = 0
  for (let s = 0; s < n; s++) { if (!wide[s] || labels[s] >= 0) continue
    let top = 0, a = 0, ws = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = -1, y1 = -1, R = 0, G = 0, B = 0; stack[top++] = s; labels[s] = k
    while (top) { const i = stack[--top], x = i % w, y = (i / w) | 0; if (on[i]) { const m = v[i]; a++; ws += m; sx += m * x; sy += m * y; R += d[i * 4]; G += d[i * 4 + 1]; B += d[i * 4 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
      for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let e = Math.max(0, x - 1); e <= Math.min(w - 1, x + 1); e++) { const q = j * w + e; if (wide[q] && labels[q] < 0) { labels[q] = k; stack[top++] = q } } }
    if (a) found.push({ k, x: (sx / ws + 0.5) / w, y: (sy / ws + 0.5) / h, x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h, area: a / n, color: [R / a / 255, G / a / 255, B / a / 255] }); k++ }
  const list = found.filter(b => b.area >= (o.min ?? 0.0004) && b.area <= (o.max ?? 0.3) && (!o.within || inside(o.within, b.x, b.y))).sort((a, b) => b.area - a.area || a.k - b.k).slice(0, o.count ?? 24), to = new Int32Array(k).fill(-1); list.forEach((b, i) => (to[b.k] = i)); for (let i = 0; i < n; i++) labels[i] = labels[i] >= 0 && on[i] ? to[labels[i]] : -1
  return { list: list.map(({ k: _, ...b }) => b), labels }
}

interface Known extends Raw { id: number; born: number; seen: number; vx: number; vy: number; path: [number, number, number][] }
/** Gives every spot a number and keeps it while the spot lives: each known blob takes the nearest new one to where it was heading. */
export class Follower {
  known: Known[] = []; next = 1; t = NaN
  smooth: number; hold: number; trail: number; aspect: number
  constructor(o: { smooth?: number; hold?: number; trail?: number } = {}, aspect = 1) { this.smooth = o.smooth ?? 0.05; this.hold = o.hold ?? 0.2; this.trail = o.trail ?? 1; this.aspect = aspect }
  reset() { this.known = []; this.next = 1; this.t = NaN }
  step(list: Raw[], t: number): Known[] {
    const dt = t - this.t; if (Math.abs(dt) < 1e-6) return this.known; if (!(dt > 0 && dt < 0.5)) this.reset(); this.t = t
    const A = this.aspect, pairs: [number, Known, Raw][] = []
    for (const k of this.known) for (const r of list) { const px = k.x + k.vx * dt, py = k.y + k.vy * dt, d = Math.hypot((r.x - px) * A, r.y - py), size = Math.sqrt(Math.max(k.area, r.area) * A), near = 0.03 + size * 0.9 + 0.25 * dt; if (d < near) pairs.push([d / near + 0.35 * Math.abs(Math.log(r.area / k.area)), k, r]) }
    pairs.sort((a, b) => a[0] - b[0]); const usedK = new Set<Known>(), usedR = new Set<Raw>(), e = this.smooth > 0 ? 1 - 2 ** (-dt / this.smooth) : 1
    for (const [, k, r] of pairs) { if (usedK.has(k) || usedR.has(r)) continue; usedK.add(k); usedR.add(r); const ox = k.x, oy = k.y; for (const q of ['x', 'y', 'x0', 'y0', 'x1', 'y1', 'area'] as const) k[q] += (r[q] - k[q]) * e; k.color = r.color; const s = Math.min(1, dt / 0.1); k.vx += ((k.x - ox) / dt - k.vx) * s; k.vy += ((k.y - oy) / dt - k.vy) * s; k.seen = t }
    for (const r of list) if (!usedR.has(r)) this.known.push({ ...r, id: this.next++, born: t, seen: t, vx: 0, vy: 0, path: [] })
    this.known = this.known.filter(k => t - k.seen <= this.hold + 1e-6); for (const k of this.known) { if (k.seen === t) k.path.push([k.x, k.y, t]); while (k.path.length && t - k.path[0][2] > this.trail) k.path.shift() }
    return this.known
  }
}

export interface SeenBlobs {
  /** blobs of frame n, in fractions of the picture (y down) */ frames: (Omit<Known, 'path'>)[][]
  /** which blob each pixel of the first frame belongs to, −1 = none */ labels: Int32Array; width: number; height: number
  /** the blobs of this instant where the picture lies on the frame: goes into `h.blobs()` */ on(f: Frame, shot?: Shot): Blob[]
}
/** Blobs of a picture or of a whole video, found once when the scene opens: `const seen = await blobsOf(clip, { by: 'motion' })`, then `h.blobs(seen.on(f, shot))`. Exact at any instant, in any order. */
export async function blobsOf(m: Media, o: FindOpts & Pick<BlobsOpts, 'res' | 'smooth' | 'hold' | 'trail'> = {}): Promise<SeenBlobs> {
  wantMedia(m, 'blobsOf'); if (m.kind === 'scan') throw new MoonError('blobsOf: pictures and videos only')
  const s = (o.res ?? 360) / Math.min(m.width, m.height), W = Math.max(8, Math.round(m.width * Math.min(1, s))), H = Math.max(8, Math.round(m.height * Math.min(1, s))), F = new Follower(o, m.aspect), frames: SeenBlobs['frames'] = [], paths: Known['path'][][] = []; let before: Pixels | undefined, labels: Int32Array = new Int32Array(0)
  for (let n = 0; n < m.frames; n++) { const p = shrink(await m.frame(n), W, H), r = findBlobs(p, o, before); if (!n) labels = r.labels; before = p; const k = F.step(r.list, m.fps ? n / m.fps : 0); frames.push(k.map(({ path: _, ...b }) => ({ ...b }))); paths.push(k.map(b => b.path.slice())) }
  return { frames, labels, width: W, height: H, on(f, shot = {}) {
    const n = m.at(f.t), at = placeOf(m, shot, f), t = m.fps ? n / m.fps : 0
    return frames[n].map((b, i) => { const c = [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(q => at.px(q as Spot)), xs = c.map(q => q[0]), ys = c.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), [x, y] = at.px([b.x, b.y]), v = at.px([b.x + b.vx, b.y + b.vy])
      return { id: b.id, x, y, bx: x0, by: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0, at: at([b.x, b.y]), area: b.area, age: m.fps ? t - b.born : f.t, live: b.seen === t, vx: v[0] - x, vy: v[1] - y, color: b.color, trail: paths[n][i].map(q => at.px([q[0], q[1]])) } })
  } }
}

/** the engine's eye: a small copy of the picture comes back from the GPU, and the boxes go into the same frame */
export class Spotter {
  private F: Follower; private before?: Pixels; private busy?: GPUBuffer; private last = NaN; private kept: Blob[] = []
  private ctx: Ctx; private o: BlobsOpts; private W: number; private H: number; private small: GPUTexture; private down: RasterProgram; private U: GPUBuffer; private inside: PostChain | null; private mix: RasterProgram | null; private boxes: GPUBuffer; private out: GPUTexture | null
  private constructor(ctx: Ctx, o: BlobsOpts, W: number, H: number, down: RasterProgram, inside: PostChain | null, mix: RasterProgram | null) {
    this.ctx = ctx; this.o = o; this.W = W; this.H = H; this.down = down; this.inside = inside; this.mix = mix; const g = ctx.gpu
    this.small = g.tex(W, H, 'rgba8unorm', 'blobs'); this.U = g.uniform(16); this.boxes = g.uniform(16 * 65, 'blobs.boxes'); this.out = mix ? g.tex(ctx.W, ctx.H, 'rgba16float', 'blobs.out') : null; this.F = new Follower(o, W / H)
  }
  static async make(ctx: Ctx, o: BlobsOpts) {
    const s = Math.min(1, (o.res ?? 270) / Math.min(ctx.W, ctx.H)), W = Math.max(8, Math.round(ctx.W * s)), H = Math.max(8, Math.round(ctx.H * s)), k = Math.max(1, Math.min(6, Math.ceil(ctx.W / W)))
    const down = await ctx.gpu.raster('blobs.look', [{ name: 't', as: 'tex' }, { name: 'O', as: 'uniform:vec4f' }], `fn fs(xy:vec2f,uv:vec2f)->vec4f{ var c=vec3f(0.); for(var i=0;i<${k * k};i++){ c+=textureSampleLevel(t,LIN,uv+(vec2f(f32(i%${k}),f32(i/${k}))+.5-${k / 2})/${k}./vec2f(${W}.,${H}.),0.).rgb; } c/=${k * k}.; if(O.x>.5){ c=1.-exp(-c); } return vec4f(clamp(c,vec3f(0.),vec3f(1.)),1.); }`, 'rgba8unorm')
    const post = o.inside?.filter(Boolean) ?? [], chain = post.length ? await PostChain.make(ctx, post) : null
    const mix = chain ? await ctx.gpu.raster('blobs.inside', [{ name: 'a', as: 'tex' }, { name: 'b', as: 'tex' }, { name: 'B', as: 'uniform:array<vec4f,65>' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ var k=0.; for(var i=1;i<=i32(B[0].x);i++){ if(all(xy>=B[i].xy)&&all(xy<=B[i].zw)){ k=1.; } } return mix(textureLoad(a,vec2i(xy),0),textureLoad(b,vec2i(xy),0),k); }') : null
    return new Spotter(ctx, o, W, H, down, chain, mix)
  }
  async run(f: Frame, img: GPUTexture): Promise<GPUTexture> {
    const { ctx, o, W, H } = this, g = ctx.gpu
    if (Math.abs(f.t - this.last) > 1e-6 || Number.isNaN(this.last)) {
      g.write(this.U, new Float32Array([o.layer ? 1 : 0, 0, 0, 0])); this.down.draw(ctx.enc, this.down.bind(o.layer ? ctx.layerTex(o.layer) : img, this.U), this.small)
      const row = Math.ceil(W * 4 / 256) * 256, buf = (this.busy ??= g.dev.createBuffer({ size: row * H, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })); ctx.enc.copyTextureToBuffer({ texture: this.small }, { buffer: buf, bytesPerRow: row }, [W, H]); ctx.flush()
      await buf.mapAsync(GPUMapMode.READ); const all = new Uint8Array(buf.getMappedRange()), data = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) data.set(all.subarray(y * row, y * row + W * 4), y * W * 4); buf.unmap()
      const now = { width: W, height: H, data }, dt = f.t - this.last, fresh = !(dt > 0 && dt < 0.5) || f.cuts.some(c => this.last < c - 1e-6 && f.t >= c - 1e-6); if (fresh) { this.F.reset(); this.before = undefined }
      const list = findBlobs(now, { ...o, threshold: o.threshold === undefined ? undefined : ev(o.threshold, f), within: (typeof o.within === 'function' ? o.within(f) : o.within)?.map(([x, y]) => [(f.cam.cx + x * f.cam.pxScale) / f.W, (f.cam.cy - y * f.cam.pxScale) / f.H]) }, this.before).list, DW = f.W / f.px, DH = f.H / f.px; this.before = now; this.last = f.t
      this.kept = this.F.step(list, f.t).map(b => ({ id: b.id, x: b.x * DW, y: b.y * DH, bx: b.x0 * DW, by: b.y0 * DH, w: (b.x1 - b.x0) * DW, h: (b.y1 - b.y0) * DH, at: [(b.x * f.W - f.cam.cx) / f.cam.pxScale, (f.cam.cy - b.y * f.H) / f.cam.pxScale] as [number, number], area: b.area, age: f.t - b.born, live: b.seen === f.t, vx: b.vx * DW, vy: b.vy * DH, color: b.color, trail: b.path.map(q => [q[0] * DW, q[1] * DH] as [number, number]) })).sort((a, b) => b.area - a.area)
    }
    f.blobs = this.kept
    if (!this.inside || !this.mix) return img
    const other = this.inside.run(ctx, f, img), u = new Float32Array(65 * 4), pad = o.pad ?? 0, B = this.kept.slice(0, 64); u[0] = B.length; B.forEach((b, i) => u.set([b.bx - pad, b.by - pad, b.bx + b.w + pad, b.by + b.h + pad].map(v => v * f.px), 4 + i * 4)); g.write(this.boxes, u)
    this.mix.draw(ctx.enc, this.mix.bind(img, other, this.boxes), this.out!); return this.out!
  }
  reset() { this.F.reset(); this.before = undefined; this.last = NaN; this.inside?.rts.forEach(r => r.reset?.()) }
  dispose() { this.small.destroy(); this.U.destroy(); this.boxes.destroy(); this.busy?.destroy(); this.out?.destroy(); this.inside?.dispose() }
}
