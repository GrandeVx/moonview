// The engine: compiles a scene into GPU programs and renders any instant of it into `out`.
// Knows nothing about Node, browsers, files or UI — a Host provides device, canvas and audio decoding.
import { Gpu, MoonError, type RasterProgram } from './gpu.ts'
import { DataSink } from './form.ts'
import { ev, clamp, smooth } from './signal.ts'
import { evalCamera, packCam, projectJS } from './camera.ts'
import { buildAudio, featIndex, STRIDE, FEAT_RATE, type AudioTrack } from './audio/index.ts'
import { Hud } from './hud.ts'
import { LOOK_WGSL } from './look.ts'
import { onLayer } from './post/kit.ts'
import { Spotter } from './blobs.ts'
import type { Frame, LayerDef, LayerRT, LayerBase, PostDef, PostRT, SceneDef } from './types.ts'

export interface Host {
  device: GPUDevice
  createCanvas(w: number, h: number): any
  /** copy a canvas into an rgba8unorm texture, premultiplied */
  uploadCanvas(canvas: any, tex: GPUTexture): void
  decodeAudio(file: string): Promise<{ sr: number; L: Float32Array; R: Float32Array }>
  /** optional memory for long computations. The key identifies the content, so nothing ever has to be invalidated; get answers null when it does not know */
  cache?: { get(key: string): Promise<ArrayBuffer | null>; put(key: string, data: ArrayBuffer): Promise<void> | void }
}
export interface EngineOpts { W: number; H: number; quality?: number; source?: string; fps?: number; /** ready-made soundtrack: skips building def.audio (used by sequences) */ audio?: AudioTrack }

export class Ctx {
  gpu: Gpu; host: Host; W: number; H: number
  /** device px per design px (short side 1080) */ px: number
  quality: number; seed: number
  /** seconds per simulation step, and how long the shutter of the current frame stays open */ simDt = 1 / 60; shutter = 0
  data = new DataSink()
  /** what the uniforms hold, as last written */ now = { globals: new Float32Array(0), params: new Float32Array(0) }
  enc!: GPUCommandEncoder
  audio!: AudioTrack
  private named = new Map<string, GPUTexture>()
  private _depth?: GPUBuffer
  constructor(host: Host, o: EngineOpts, seed: number) { this.gpu = new Gpu(host.device); this.host = host; this.W = o.W; this.H = o.H; this.px = Math.min(o.W, o.H) / 1080; this.quality = o.quality ?? 1; this.seed = seed }
  begin() { this.enc = this.gpu.dev.createCommandEncoder() }
  submit() { this.gpu.dev.queue.submit([this.enc.finish()]); for (const t of this.old) t.destroy(); this.old = [] }
  private old: { destroy(): void }[] = []
  /** destroy a resource once the commands recorded so far have been sent */
  retire(t: { destroy(): void }) { this.old.push(t) }
  /** the scene's look right now, for layers that must come out of it unchanged (pictures) */
  look: (f: Frame) => { exposure: number; gamma: number; curve: number } = () => ({ exposure: 1, gamma: 1, curve: 0 })
  /** submit work so far and keep recording. Always use ctx.enc afterwards. */
  flush() { this.submit(); this.begin() }
  /** shared z-buffer (u32, view depth × 65536), cleared to max each frame */
  depth() { return (this._depth ??= this.gpu.buffer(this.W * this.H * 4, undefined, 'depth')) }
  get hasDepth() { return !!this._depth }
  setTex(name: string, t: GPUTexture) { this.named.set(name, t) }
  layerTex(name: string) { const t = this.named.get(name); if (!t) throw new MoonError(`layer "${name}" not found (it must be named and come before its reader)`); return t }
  async read(b: GPUBuffer, size = b.size): Promise<ArrayBuffer> {
    const r = this.gpu.dev.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })
    const e = this.gpu.dev.createCommandEncoder(); e.copyBufferToBuffer(b, 0, r, 0, size); this.gpu.dev.queue.submit([e.finish()])
    await r.mapAsync(GPUMapMode.READ); const out = r.getMappedRange().slice(0); r.destroy(); return out
  }
}

const BLEND: Record<string, GPUBlendState> = {
  add: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } },
  over: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } },
  screen: { color: { srcFactor: 'one', dstFactor: 'one-minus-src' }, alpha: { srcFactor: 'one', dstFactor: 'one' } },
  mul: { color: { srcFactor: 'dst', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } },
  max: { color: { srcFactor: 'one', dstFactor: 'one', operation: 'max' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'max' } },
}

/** runs a chain of post effects, ping-ponging; returns the texture holding the result */
export class PostChain {
  rts: PostRT[]; a: GPUTexture; b: GPUTexture
  constructor(rts: PostRT[], a: GPUTexture, b: GPUTexture) { this.rts = rts; this.a = a; this.b = b }
  static async make(ctx: Ctx, defs: PostDef[], format: GPUTextureFormat = 'rgba16float') { return new PostChain(await Promise.all(defs.map(d => d.create(ctx))), ctx.gpu.tex(ctx.W, ctx.H, format, 'post.a'), ctx.gpu.tex(ctx.W, ctx.H, format, 'post.b')) }
  run(ctx: Ctx, f: Frame, src: GPUTexture) { let s = src, d = this.a; for (const r of this.rts) { r.render(ctx.enc, f, s, d); const next = d === this.a ? this.b : this.a; s = d; d = next } return s }
  dispose() { this.rts.forEach(r => r.dispose?.()); this.a.destroy(); this.b.destroy() }
}

/** A stack of layers composited into one linear-light texture. Used by scenes and by group(). */
export class Stack {
  ctx!: Ctx; defs!: LayerDef[]; rts!: LayerRT[]
  comp = new Map<string, { p: RasterProgram; u: GPUBuffer[] }>()
  scratch!: GPUTexture; own: (GPUTexture | null)[] = []; posts: (PostChain | null)[] = []; us: GPUBuffer[] = []
  static async make(ctx: Ctx, defs: LayerDef[]) {
    const s = new Stack(); s.ctx = ctx; s.defs = defs.filter(Boolean)
    s.scratch = ctx.gpu.tex(ctx.W, ctx.H, 'rgba16float', 'scratch')
    s.rts = []
    for (const d of s.defs) { if (d.hidden && !d.name) throw new MoonError(`${d.kind}: a hidden layer needs a name, or nobody can read it`) // sequential: later layers may refer to earlier textures
      const own = d.name ? ctx.gpu.tex(ctx.W, ctx.H, 'rgba16float', d.name) : null
      s.own.push(own); if (d.name) ctx.setTex(d.name, own!)
      s.rts.push(await d.create(ctx))
      s.posts.push(d.post?.length ? await PostChain.make(ctx, onLayer(d.post.filter(Boolean))) : null)
      s.us.push(ctx.gpu.uniform(16))
      const m = d.blend ?? 'add'
      if (!s.comp.has(m)) s.comp.set(m, { p: await ctx.gpu.raster(`composite.${m}`, [{ name: 't', as: 'tex' }, { name: 'O', as: 'uniform:vec4f' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ return textureLoad(t,vec2i(xy),0)*O.x; }', 'rgba16float', BLEND[m]), u: [] })
    }
    return s
  }
  async render(f: Frame, target: GPUTexture) {
    const { ctx } = this
    clearTex(ctx.enc, target)
    for (let i = 0; i < this.defs.length; i++) {
      const d = this.defs[i], op = layerOpacity(d, f), tex = this.own[i] ?? this.scratch
      if (op <= 0.0005) { if (this.own[i]) clearTex(ctx.enc, tex); continue }
      await this.rts[i].render(ctx.enc, f, tex, target)
      const res = this.posts[i] ? this.posts[i]!.run(ctx, f, tex) : tex
      if (this.posts[i] && this.own[i] && res !== tex) ctx.enc.copyTextureToTexture({ texture: res }, { texture: tex }, [ctx.W, ctx.H])
      if (d.hidden) continue
      ctx.gpu.write(this.us[i], new Float32Array([op, 0, 0, 0]))
      const c = this.comp.get(d.blend ?? 'add')!
      c.p.draw(ctx.enc, c.p.bind(res, this.us[i]), target, false)
    }
  }
  get stateful() { return this.rts.some(r => r.step) }
  step(f: Frame) { for (const r of this.rts) r.step?.(this.ctx.enc, f) }
  reset() { for (const r of this.rts) r.reset?.(); for (const p of this.posts) p?.rts.forEach(r => r.reset?.()) }
  /** forget feedback history without rewinding simulations */
  resetPost() { for (const p of this.posts) p?.rts.forEach(r => r.reset?.()); for (const r of this.rts) r.resetPost?.() }
  async after(f: Frame) { for (let i = 0; i < this.rts.length; i++) if (this.rts[i].after && layerOpacity(this.defs[i], f) > 0.0005) await this.rts[i].after!(f) }
  get readsBack() { return this.rts.some(r => r.after) }
  dispose() { this.rts.forEach(r => r.dispose?.()); this.posts.forEach(p => p?.dispose()); this.own.forEach(t => t?.destroy()); this.us.forEach(u => u.destroy()); this.scratch.destroy() }
}
const clearTex = (enc: GPUCommandEncoder, t: GPUTexture) => enc.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }).end()
export const layerOpacity = (d: LayerBase, f: Frame) => {
  let o = ev(d.opacity ?? 1, f) as number
  if (d.when) { const [a, b] = d.when, [i, j] = [d.fade ?? 0].flat(), k = j ?? i; o *= i || k ? (i ? smooth(a, a + i, f.t) : f.t >= a - 1e-6 ? 1 : 0) * (b >= f.dur - 1e-3 ? 1 : k ? 1 - smooth(b - k, b, f.t) : f.t < b - 1e-6 ? 1 : 0) : f.t >= a - 1e-6 && f.t < b - 1e-6 ? 1 : 0 }
  return o
}
/** seconds of history needed by the effects inside a list of layers */
const mem = (d: { memory?: number | ((t: number) => number) } | null | undefined | false, t: number) => (d ? typeof d.memory === 'function' ? d.memory(t) : d.memory ?? 0 : 0)
const memoryOf = (ls: (LayerDef | null | undefined | false)[], t: number) => Math.max(0, ...ls.flatMap(l => (l ? [mem(l, t), ...(l.post ?? []).map(p => mem(p, t))] : [])))
/** Nest layers: composite them together, then apply `post`, `opacity`, `when`, `blend` to the result. */
export function group(layers: LayerDef[], o: LayerBase = {}): LayerDef {
  return { kind: 'group', blend: 'add', memory: t => memoryOf(layers, t), ...o, async create(ctx: Ctx) {
    const s = await Stack.make(ctx, layers)
    return { render: (_e, f, target) => s.render(f, target), ...(s.stateful ? { step: (_e: any, f: Frame) => s.step(f) } : {}), reset: () => s.reset(), resetPost: () => s.resetPost(), ...(s.readsBack ? { after: (f: Frame) => s.after(f) } : {}), dispose: () => s.dispose() }
  } }
}

const CURVE = { film: 0, log: 1, linear: 2 }
export interface Renderer { def: any; W: number; H: number; fps: number; duration: number; out: GPUTexture; audio: AudioTrack; device: GPUDevice; frame(t: number): Promise<Frame>; still(t: number): Promise<Frame>; dispose(): void }

export class Engine implements Renderer {
  def: SceneDef; ctx: Ctx; W: number; H: number; fps: number; duration: number; out: GPUTexture; device: GPUDevice
  audio!: AudioTrack; private o: EngineOpts
  private names: string[] = []; private G: GPUBuffer; private PB: GPUBuffer
  private stack!: Stack; private hdr!: PostChain | null; private disp!: PostChain | null; private fin!: PostChain | null
  private scene!: GPUTexture; private graded!: GPUTexture; private comped!: GPUTexture; private hudTex?: GPUTexture; private canvas: any
  private look!: RasterProgram; private lookU: GPUBuffer; private hudP!: RasterProgram; private encode!: RasterProgram
  private simN = 0; private spotter: Spotter | null = null; private cuts: number[]

  static async create(host: Host, def: SceneDef, o: EngineOpts) { const e = new Engine(host, def, o); await e.init(); return e }
  private constructor(host: Host, def: SceneDef, o: EngineOpts) {
    this.def = def; this.o = o; this.W = o.W; this.H = o.H; this.fps = o.fps ?? def.fps ?? 30; this.duration = def.duration; this.device = host.device
    this.ctx = new Ctx(host, o, def.seed ?? 1); this.ctx.simDt = 1 / (def.simRate ?? 60); this.ctx.shutter = (def.shutter ?? 0.5) / this.fps
    const l = def.look ?? {}, curve = CURVE[l.curve ?? 'film']; this.ctx.look = f => ({ exposure: ev(l.exposure ?? 1, f), gamma: ev(l.gamma ?? 1, f), curve })
    const g = this.ctx.gpu
    this.G = g.uniform(400, 'G'); this.PB = g.uniform(2048, 'PP'); this.lookU = g.uniform(64, 'look')
    this.out = g.tex(o.W, o.H, 'rgba8unorm', 'out')
    this.cuts = [...(def.cuts ?? []), ...((def.camera as any)?.cuts ?? [])].sort((a, b) => a - b)
  }

  /** one stable closure per engine: caches of past/future values are keyed by it */
  private atFn?: (t: number) => Frame
  /** evaluate everything the scene knows at time t */
  at(t: number): Frame {
    const { def, W, H, fps, audio } = this
    const f: any = {
      t, n: Math.round(t * fps), dt: 1 / fps, dur: def.duration, p: clamp(t / def.duration), fps, W, H, aspect: W / H, portrait: H > W, px: this.ctx.px, P: {}, stage: [0, 0, 1, 1], audio, boxes: {}, blobs: [], source: this.o.source ?? '', cuts: this.cuts, at: (this.atFn ??= (t: number) => this.at(t)),
      hit: (name: string, decay = 0.25) => { let s = 0; for (const e of audio.events) if (e.name === name && t >= e.t) s = Math.max(s, Math.exp(-(t - e.t) / decay)); return s },
      feat: (name: string, tt = t) => { const k = featIndex(name); if (k < 0) throw new MoonError(`unknown audio feature "${name}"`); const x = clamp(tt * FEAT_RATE, 0, audio.nFeat - 1), i = Math.floor(x), j = Math.min(i + 1, audio.nFeat - 1); return audio.feats[i * STRIDE + k] * (1 - x + i) + audio.feats[j * STRIDE + k] * (x - i) },
    }
    f.spec = (x: number, tt = t) => { if (tt < 0) return 0; const nb = STRIDE - 16, y = clamp(x) * (nb - 1), b = Math.floor(y), i = Math.round(clamp(tt * FEAT_RATE, 0, audio.nFeat - 1)) * STRIDE + 16; return audio.feats[i + b] * (1 - y + b) + audio.feats[i + Math.min(b + 1, nb - 1)] * (y - b) }
    for (const k in def.params) f.P[k] = ev(def.params[k], f)
    const s = ev(def.stage ?? [0, 0, 1, 1], f)
    f.cam = evalCamera(def.camera ?? {}, f, [s[0] * W, s[1] * H, s[2] * W, s[3] * H]); f.stage = s
    f.project = (p: number[]) => projectJS(f.cam, p)
    return f
  }

  private async init() {
    const { def, ctx } = this, g = ctx.gpu, dev = g.dev
    ctx.audio = this.audio = this.o.audio ?? await buildAudio(def.audio, def.duration, ctx.host)
    const f0 = this.at(0)
    const names = (this.names = Object.keys(def.params ?? {}))
    if (names.length > 64) throw new MoonError('at most 64 params')
    const ty = names.map(k => { const v = f0.P[k]; const n = Array.isArray(v) ? v.length : 1; if (n > 4) throw new MoonError(`param ${k}: at most 4 components`); if (![v].flat().every(x => typeof x === 'number' || typeof x === 'boolean')) throw new MoonError(`param ${k}: must be number(s), got ${JSON.stringify(v)}`); return ['f32', 'vec2f', 'vec3f', 'vec4f'][n - 1] })
    const sw = ['.x', '.xy', '.xyz', '']
    g.setCommon(`struct Params { ${names.map((k, i) => `${k}:${ty[i]},`).join(' ') || '_none:f32,'} };`,
      names.map((k, i) => `  P.${k}=mix(PP[${i * 2}],PP[${i * 2 + 1}],s)${sw[['f32', 'vec2f', 'vec3f', 'vec4f'].indexOf(ty[i])]};`).join('\n'), def.wgsl)

    this.scene = g.tex(ctx.W, ctx.H, 'rgba16float', 'scene'); this.graded = g.tex(ctx.W, ctx.H, 'rgba16float', 'graded')
    this.stack = await Stack.make(ctx, def.layers)
    const sp = (s: string) => (def.post ?? []).filter(p => p && p.space === s)
    const chain = async (s: string) => (sp(s).length ? PostChain.make(ctx, sp(s)) : null)
    this.hdr = await chain('hdr'); this.disp = await chain('display'); this.fin = await chain('final')
    this.spotter = def.blobs ? await Spotter.make(ctx, def.blobs) : null
    this.look = await g.raster('look', [{ name: 't', as: 'tex' }, { name: 'L', as: 'uniform:array<vec4f,4>' }], LOOK_WGSL)
    this.encode = await g.raster('encode', [{ name: 't', as: 'tex' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ let n=h4(u32(xy.x)+u32(xy.y)*8192u,u32(G.misc.x)); return vec4f(textureLoad(t,vec2i(xy),0).rgb+(n.xyz+n.yzw-1.)*.7/255.,1.); }', 'rgba8unorm')
    if (def.hud) {
      this.canvas = ctx.host.createCanvas(ctx.W, ctx.H); this.hudTex = g.tex(ctx.W, ctx.H, 'rgba8unorm', 'hud'); this.comped = g.tex(ctx.W, ctx.H, 'rgba16float', 'comped')
      this.hudP = await g.raster('hud', [{ name: 't', as: 'tex' }, { name: 'h', as: 'tex' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ let a=textureLoad(t,vec2i(xy),0).rgb; let h=textureLoad(h,vec2i(xy),0); return vec4f(a*(1.-h.a)+h.rgb,1.); }')
    }
    // group 0
    const au = this.audio, n = Math.max(1, au.L.length), inter = new Float32Array(n * 2)
    for (let i = 0; i < au.L.length; i++) { inter[i * 2] = au.L[i]; inter[i * 2 + 1] = au.R[i] }
    const up = (d: Float32Array, l: string) => { const b = g.buffer(d.byteLength, undefined, l); g.write(b, d); return b }
    this.bufs = [up(inter, 'audio'), up(au.feats, 'feats'), g.buffer(Math.max(4, ctx.data.size) * 16, undefined, 'data')]
    g.write(this.bufs[2], ctx.data.merged())
    g.group0 = dev.createBindGroup({ layout: g.g0, entries: [...[this.G, this.PB, ...this.bufs].map((buffer, binding) => ({ binding, resource: { buffer } })),
      { binding: 5, resource: dev.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }) },
      { binding: 6, resource: dev.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' }) }] })
    this.bindTime(f0, f0)
    for (const fill of ctx.data.fills) await fill(ctx, this.bufs[2])
    this.stack.reset()
  }
  private bufs: GPUBuffer[] = []

  private bindTime(a: Frame, b: Frame) {
    const { W, H, px, seed } = this.ctx, au = this.audio, s = (a as any).stage
    const u = new Float32Array(100)
    u.set([W, H, px, W / H, a.t, b.t, a.dt, a.dur, a.n, seed, a.fps, au.L.length, au.sr, au.nFeat, FEAT_RATE, STRIDE, s[0] * W, s[1] * H, s[2] * W, s[3] * H, ...packCam(a.cam), ...packCam(b.cam)])
    this.ctx.gpu.write(this.G, u)
    const p = new Float32Array(512)
    this.names.forEach((k, i) => { p.set([a.P[k]].flat().map(Number), i * 8); p.set([b.P[k]].flat().map(Number), i * 8 + 4) })
    this.ctx.gpu.write(this.PB, p); this.ctx.now = { globals: u, params: p }
  }

  /** Render the instant t into `out`. Any order; stateful scenes re-simulate when going backwards. */
  async frame(t: number): Promise<Frame> {
    const { ctx, def } = this, g = ctx.gpu
    let t1 = t + (def.shutter ?? 0.5) / this.fps
    for (const c of this.cuts) if (c > t + 1e-6 && c < t1) t1 = c - 1e-4
    ctx.shutter = t1 - t
    if (this.stack.stateful) {
      // state covers the whole shutter interval, so layers interpolate history and never extrapolate
      const h = ctx.simDt, N = Math.max(0, Math.ceil(t1 / h - 1e-4))
      if (N < this.simN) { this.stack.reset(); this.simN = 0 }
      for (let k = 1; this.simN < N; k++) {
        const a = this.at(this.simN * h)
        this.bindTime(a, this.at((this.simN + 1) * h))
        ctx.begin(); this.stack.step(a); ctx.submit(); this.simN++
        if (k % 60 === 0) await g.dev.queue.onSubmittedWorkDone()
      }
    }
    const f = this.at(t)
    this.bindTime(f, this.at(t1))
    ctx.begin()
    if (ctx.hasDepth) g.write(ctx.depth(), (this.farDepth ??= new Uint32Array(ctx.W * ctx.H).fill(0xffffffff)))
    for (const l of ctx.data.live) { const d = await l.update(f); if (d) g.write(this.bufs[2], d, l.offset * 16) }
    await this.stack.render(f, this.scene)
    const lit = this.hdr ? this.hdr.run(ctx, f, this.scene) : this.scene
    const l = def.look ?? {}, e = (s: any, d: any) => ev(s ?? d, f)
    const inv = e(l.invert, 0), bg = e(l.bg, [0, 0, 0]), fg = e(l.fg, [1, 1, 1])
    g.write(this.lookU, new Float32Array([e(l.exposure, 1), e(l.gamma, 1), inv, e(l.grain, 0), CURVE[l.curve ?? 'film'], e(l.vignette, 0), 0, 0, ...bg, 0, ...fg, 0]))
    this.look.draw(ctx.enc, this.look.bind(lit, this.lookU), this.graded)
    let img = this.disp ? this.disp.run(ctx, f, this.graded) : this.graded
    if (this.stack.readsBack) { ctx.flush(); await this.stack.after(f) }
    if (this.spotter) img = await this.spotter.run(f, img)
    if (def.hud) {
      const c = this.canvas.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, ctx.W, ctx.H); c.scale(ctx.px, ctx.px)
      const h = new Hud(c, f), css = (v: number[]) => `rgb(${v.map(x => Math.round(clamp(x) * 255)).join(',')})`
      const mixc = (a: number[], b: number[]) => a.map((x, i) => x + (b[i] - x) * inv)
      h.fg = css(mixc(fg, bg)); h.bg = css(mixc(bg, fg))
      c.save(); def.hud(h, f); c.restore()
      ctx.host.uploadCanvas(this.canvas, this.hudTex!)
      this.hudP.draw(ctx.enc, this.hudP.bind(img, this.hudTex!), this.comped); img = this.comped
    }
    if (this.fin) img = this.fin.run(ctx, f, img)
    this.encode.draw(ctx.enc, this.encode.bind(img), this.out)
    ctx.submit()
    return f
  }
  private farDepth?: Uint32Array

  /** Render t as it would look in playback: prerolls enough history for feedback effects. */
  async still(t: number) {
    const past = Math.max(this.def.memory ?? 0, this.def.blobs ? this.def.blobs.memory ?? 0.6 : 0, ...(this.def.post ?? []).map(p => mem(p, t)), memoryOf(this.def.layers, t))
    if (past > 0) { const n = Math.ceil(Math.min(past, t) * this.fps); this.resetPost(); for (let k = n; k > 0; k--) await this.frame(t - k / this.fps) }
    return this.frame(t)
  }
  private resetPost() { this.spotter?.reset(); for (const c of [this.hdr, this.disp, this.fin]) c?.rts.forEach(r => r.reset?.()); this.stack.resetPost() }

  dispose() { this.stack.dispose(); this.spotter?.dispose(); for (const c of [this.hdr, this.disp, this.fin]) c?.dispose(); for (const x of [this.scene, this.graded, this.comped, this.hudTex, this.out, this.G, this.PB, this.lookU, ...this.bufs]) x?.destroy() }
}
