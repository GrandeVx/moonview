// Runs a scene live: one renderer to play (its size and sample count follow the machine), one to look at (full quality,
// built when paused). A renderer never runs two frames at once; a scene that fails to compile never replaces one that works.
import type { Host, Renderer, EngineOpts, Frame, SceneDef } from 'moonview'
import { Screen } from './host.ts'

type Core = typeof import('moonview')
declare global { interface Window { load(url: string): Promise<any>; MOON: { scene: string | null; home: string } } }

/** the only place that knows how a scene becomes a renderer */
export const makeRenderer = (core: Core, host: Host, def: any, o: EngineOpts): Promise<Renderer> => core.createRenderer(host, def, o)

/** [scale, quality], best first */
const LEVELS: [number, number][] = [[1, 1], [0.75, 0.75], [0.5, 0.5], [0.375, 0.3], [0.25, 0.15]]
const weight = ([s, q]: [number, number]) => 0.5 * s * s + 0.5 * q
const even = (x: number) => Math.max(2, Math.round(x / 2) * 2)

class Slot {
  r: Renderer; level: [number, number]; private chain: Promise<any> = Promise.resolve(); dead = false
  constructor(r: Renderer, level: [number, number]) { this.r = r; this.level = level }
  run<T>(f: (r: Renderer) => Promise<T>): Promise<T> { const p = this.chain.then(() => { if (this.dead) throw new Gone(); return f(this.r) }); this.chain = p.catch(() => {}); return p }
  dispose() { this.dead = true; this.chain = this.chain.then(() => this.r.dispose()) }
}
class Gone extends Error {}

/** the clock. With sound, the audio hardware is the master; without, performance.now() */
class Sound {
  private ctx?: AudioContext; private src?: AudioBufferSourceNode; private vol?: GainNode; private buf?: AudioBuffer; private track?: any
  private from = 0; private at = 0; private a = 0; private b = 1; private loop = false; private live = false; muted = false
  async start(track: Renderer['audio'], t: number, a: number, b: number, loop: boolean) {
    this.stop(); this.a = a; this.b = b; this.loop = loop; this.from = t; this.at = performance.now(); this.live = false
    if (track.silent || track.L.length < 100) return
    const ctx = (this.ctx ??= new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }))
    if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise(ok => setTimeout(ok, 400))])
    this.at = performance.now(); if (ctx.state !== 'running') return
    if (this.track !== track) { this.buf = ctx.createBuffer(2, track.L.length, track.sr); this.buf.copyToChannel(track.L as any, 0); this.buf.copyToChannel(track.R as any, 1); this.track = track }
    this.vol ??= (() => { const g = ctx.createGain(); g.connect(ctx.destination); return g })(); this.vol.gain.value = this.muted ? 0 : 1
    const s = (this.src = ctx.createBufferSource()); s.buffer = this.buf!; s.connect(this.vol)
    if (loop) { s.loop = true; s.loopStart = a; s.loopEnd = Math.min(b, this.buf!.duration) }
    this.live = true; this.at = ctx.currentTime + 0.02; s.start(this.at, Math.min(t, this.buf!.duration))
  }
  stop() { try { this.src?.stop() } catch {} this.src?.disconnect(); this.src = undefined }
  mute(m: boolean) { this.muted = m; if (this.vol) this.vol.gain.value = m ? 0 : 1 }
  time() {
    const c = this.ctx, dt = this.live ? Math.max(0, c!.currentTime - this.at - (c!.outputLatency || c!.baseLatency || 0)) : (performance.now() - this.at) / 1000
    const t = this.from + dt; return this.loop && t >= this.b ? this.a + ((t - this.a) % (this.b - this.a)) : t
  }
}

export interface Fault { message: string; stack?: string; diagnosed?: boolean }
export interface Status { scale: number; quality: number; fps: number; cost: number; refined: boolean; refining: boolean; waiting: boolean; W: number; H: number }
export interface PlayerEvents { loaded(): void; frame(f: Frame): void; tick(t: number): void; state(): void; fault(f: Fault): void }

export class Player {
  host: Host; screen: Screen; on: PlayerEvents; core?: Core
  name = ''; source = ''; def?: SceneDef & { isSequence?: boolean }
  /** null: what the scene asks for */ format: string | null = null
  /** auto, or a fixed scale */ quality: 'auto' | number = 'auto'
  solo: number | null = null
  t = 0; playing = false; loop = true; range: [number, number] | null = null
  private sound = new Sound(); private play_?: Slot; private full?: Slot; private shown?: Slot
  private idx = 2; private banned = new Map<number, number>(); private costs: number[] = []; private switching = false
  private gen = 0; private busy = false; private dirty = false; private refineId = 0; private refineTimer: any; private lastN = -1; private fullCost = 1e9
  private stamps: number[] = []; private cost = 0; private refining = false

  constructor(host: Host, screen: Screen, on: PlayerEvents) { this.host = host; this.screen = screen; this.on = on; const loop = () => { requestAnimationFrame(loop); this.tick() }; loop() }

  get r() { return this.play_?.r }
  get duration() { return this.r?.duration ?? 1 }
  get fps() { return this.r?.fps ?? 30 }
  get formatName() { return this.format ?? this.def?.format ?? '9:16' }
  get inOut(): [number, number] { return this.range ?? [0, this.duration] }
  size(scale = 1): [number, number] { const f = this.core?.FORMATS[this.formatName] ?? this.formatName.split('x').map(Number); return [even((f[0] || 1080) * scale), even((f[1] || 1920) * scale)] }
  get status(): Status { const s = this.shown, now = performance.now(); return { scale: s?.level[0] ?? 0, quality: s?.level[1] ?? 0, fps: this.playing ? this.stamps.filter(x => now - x < 1000).length : 0, cost: this.cost, refined: !!s && s === this.full, refining: this.refining || (!this.playing && this.busy), waiting: this.playing && !!this.hold, W: s?.r.W ?? 0, H: s?.r.H ?? 0 } }

  /** the smallest level that still fills the pixels on screen */
  private get top() { const need = this.screen.canvas.width / this.size()[0]; let i = 0; while (i < LEVELS.length - 1 && LEVELS[i + 1][0] >= need * 0.97) i++; return Math.min(i, 2) }
  private get level(): [number, number] { return this.quality === 'auto' ? LEVELS[Math.max(this.idx, this.top)] : [this.quality, this.quality] }
  private make(core: Core, def: any, level: [number, number], source: string, audio?: any) { const [W, H] = this.size(level[0]); return makeRenderer(core, this.host, def, { W, H, quality: level[1], source, audio }).then(r => new Slot(r, level)) }
  private view(def: any) { return this.solo === null || !def.layers ? def : { ...def, layers: def.layers.filter(Boolean).map((l: any, i: number) => (i === this.solo ? l : { ...l, opacity: 0 })) } }

  /** Compile a scene from disk. Resolves true if it is now on screen; otherwise the previous picture goes on. */
  async load(name: string, source: string) {
    const gen = ++this.gen, fresh = name !== this.name
    let slot: Slot | undefined
    try {
      const m = await window.load(`/@scene/${name}.js?n=${Date.now()}`)
      let def = m.scene.default; if (typeof def === 'function') def = await def()
      if (!def?.duration) throw new Error('the default export must be a scene({ … }) with a duration')
      if (gen !== this.gen) return false
      const prev = { core: this.core, def: this.def, format: this.format }
      this.core = m.core; this.def = def; if (fresh) this.format = null
      try {
        slot = await this.make(m.core, this.view(def), this.level, source)
        const t = fresh ? 0 : Math.min(this.t, slot.r.duration - 1 / slot.r.fps)
        await slot.run(r => r.frame(Math.max(0, t)))
      } catch (e) { if (gen === this.gen) { this.core = prev.core ?? m.core; this.def = prev.def; this.format = prev.format } throw e }
      if (gen !== this.gen) { slot.dispose(); return false }
      if (fresh) { this.pause(); this.t = 0; this.range = null; this.solo = null; this.banned.clear() }
      this.name = name; this.source = source; this.t = Math.min(this.t, slot.r.duration - 1 / slot.r.fps)
      if (this.range && this.range[1] > slot.r.duration) this.range = null
      this.swap(slot); if (this.playing) void this.restart()
      this.on.loaded(); return true
    } catch (e: any) { slot?.dispose(); if (gen === this.gen) this.on.fault({ message: e?.message ?? String(e), stack: e?.stack }); return false }
  }
  /** same scene, other size, quality or solo */
  private async rebuild(level = this.level) {
    if (!this.core || !this.def) return
    const gen = ++this.gen, audio = this.r?.audio
    try {
      const slot = await this.make(this.core, this.view(this.def), level, this.source, audio)
      await slot.run(r => r.frame(this.t))
      if (gen !== this.gen) return slot.dispose()
      this.swap(slot); this.on.state()
    } catch (e: any) { if (gen === this.gen) this.on.fault({ message: e.message, stack: e.stack }) }
  }
  private swap(slot: Slot, keepFull = false) {
    const old = this.play_; this.play_ = slot; if (old !== this.full) old?.dispose()
    if (!keepFull) { this.full?.dispose(); this.full = undefined; this.fullCost = 1e9 }
    this.costs = []; this.lastN = -1; this.dirty = true
    if (!keepFull) { this.shown = slot; this.redraw() }
    this.cancelRefine()
  }
  setFormat(f: string) { this.format = f; return this.rebuild() }
  setQuality(q: 'auto' | number) { this.quality = q; return this.rebuild() }
  setSolo(i: number | null) { this.solo = i; return this.rebuild() }

  // ---- transport ----
  async play() { if (this.playing || !this.r) return; const [a, b] = this.inOut; if (this.t >= b - 1.5 / this.fps || this.t < a) this.t = a; this.playing = true; this.cancelRefine(); this.stamps = []; this.costs = []; this.on.state(); await this.restart() }
  pause() { if (!this.playing) return; this.playing = false; this.hold = 0; this.sound.stop(); this.t = Math.min(Math.round(this.t * this.fps) / this.fps, this.duration - 1 / this.fps); this.dirty = true; this.on.state() }
  toggle() { return this.playing ? this.pause() : this.play() }
  /** a simulation has to catch up with the playhead before the clock may run */
  private async restart() {
    const id = (this.hold = ++this.holds), slot = this.play_!; this.sound.stop()
    try { if ((slot.r as any).stack?.stateful) { this.on.state(); const t = this.t; await slot.run(r => r.frame(t)) } } catch (e) { if (!(e instanceof Gone)) this.on.fault({ message: (e as Error).message, stack: (e as Error).stack }) }
    if (id !== this.hold || !this.playing) return
    const [a, b] = this.inOut; await this.sound.start(this.r!.audio, this.t, a, b, this.loop); if (id === this.hold) { this.hold = 0; if (!this.playing) this.sound.stop() }
  }
  /** nonzero while the clock is stopped, waiting */ private hold = 0; private holds = 0
  seek(t: number) { this.t = Math.max(0, Math.min(this.duration - 1 / this.fps, Math.round(t * this.fps) / this.fps)); this.dirty = true; this.cancelRefine(); if (this.playing) void this.restart(); this.on.tick(this.t) }
  step(frames: number) { this.pause(); this.seek(this.t + frames / this.fps) }
  setRange(r: [number, number] | null) { this.range = r && r[1] - r[0] > 2 / this.fps && (r[0] > 0.001 || r[1] < this.duration - 0.001) ? r : null; if (this.playing) { const [a, b] = this.inOut; if (this.t < a || this.t > b) this.t = a; void this.restart() } this.on.state() }
  setLoop(l: boolean) { this.loop = l; if (this.playing) void this.restart(); this.on.state() }
  mute(m: boolean) { this.sound.mute(m) }

  // ---- frames ----
  redraw() { if (this.shown && !this.shown.dead) this.screen.draw(this.shown.r.out) }
  private tick() {
    const slot = this.play_; if (!slot) return
    if (this.playing) {
      if (this.hold) return
      const t = this.sound.time(), end = this.inOut[1]
      if (!this.loop && t >= end) { this.pause(); this.t = Math.max(0, Math.min(end, this.duration) - 1 / this.fps); return }
      this.t = Math.min(t, this.duration); this.on.tick(this.t)
      const n = Math.min(Math.floor(this.t * this.fps + 0.01), Math.round(this.duration * this.fps) - 1)
      if (this.busy || n === this.lastN) return
      this.lastN = n; void this.draw(slot, n / this.fps)
    } else if (this.dirty && !this.busy) {
      this.dirty = false; this.lastN = -1
      void this.draw(this.full && this.fullCost < 45 ? this.full : slot, this.t)
    }
  }
  private async draw(slot: Slot, t: number) {
    this.busy = true; const t0 = performance.now(), gen = this.gen
    try {
      const f = await slot.run(async r => { const f = await r.frame(t); this.shown = slot; this.screen.draw(r.out); return f })
      this.on.frame(f)
      await this.host.device.queue.onSubmittedWorkDone()
      this.cost = performance.now() - t0; this.stamps.push(performance.now()); if (this.stamps.length > 130) this.stamps.shift()
      if (this.playing) this.adapt(this.cost)
      else if (!this.dirty) this.scheduleRefine()
    } catch (e: any) { if (!(e instanceof Gone) && gen === this.gen) { this.pause(); this.dirty = false; this.on.fault({ message: e.message, stack: e.stack }) } }
    this.busy = false; if (this.playing) this.tick(); else this.on.state()
  }

  /** keep the scene's frame rate: fewer pixels and samples when frames are late, more when there is time to spare */
  private adapt(cost: number) {
    if (this.quality !== 'auto' || this.switching) return
    this.costs.push(cost); if (this.costs.length < 10) return
    const c = this.costs.slice(2).sort((a, b) => a - b)[Math.floor((this.costs.length - 2) / 2)], budget = 1000 / this.fps, i = Math.max(this.idx, this.top), now = performance.now()
    const guess = (j: number) => c * weight(LEVELS[j]) / weight(LEVELS[i])
    let j = i
    if (c > budget * 0.98) { while (j < LEVELS.length - 1 && (j === i || guess(j) > budget * 0.85)) j++; if (j !== i) this.banned.set(i, now + 30000) }
    else if (this.costs.length >= 40) { if (i > this.top && guess(i - 1) < budget * 0.75 && (this.banned.get(i - 1) ?? 0) < now) j = i - 1; this.costs = this.costs.slice(-12) }
    else return
    if (j === i) { if (this.costs.length > 40) this.costs = []; return }
    this.idx = j; this.switching = true
    const gen = this.gen
    this.make(this.core!, this.view(this.def), LEVELS[j], this.source, this.r!.audio)
      .then(s => { if (gen === this.gen) { this.swap(s, true); this.on.state() } else s.dispose() }, () => {}).finally(() => { this.switching = false; this.costs = [] })
  }

  /** when nothing moves: the same instant at full size and sample count */
  private cancelRefine() { this.refineId++; clearTimeout(this.refineTimer); this.refining = false }
  private scheduleRefine() {
    clearTimeout(this.refineTimer)
    if (this.quality !== 'auto' || (this.shown === this.full && this.full && !(this.def as any)?.memory && !this.def?.post?.length)) return
    this.refineTimer = setTimeout(() => void this.refine(), 140)
  }
  private async refine() {
    const id = ++this.refineId, gen = this.gen, t = this.t, off = () => id !== this.refineId || gen !== this.gen || this.playing
    this.refining = true; this.on.state()
    try {
      if (!this.full) { const s = await this.make(this.core!, this.view(this.def), [1, 1], this.source, this.r!.audio); if (gen !== this.gen || this.full) return s.dispose(); this.full = s }
      const full = this.full
      if (off()) return
      // simulations have a past to go through: walk it in small steps, so that any key press can interrupt
      const past = (full.r as any).stack?.stateful ? (full as any).walked ?? 0 : t
      for (let x = past <= t ? past : 0; x < t; x += 0.25) { if (off()) return; await full.run(r => r.frame(x)); await this.host.device.queue.onSubmittedWorkDone(); (full as any).walked = x }
      if (off()) return
      const t0 = performance.now(), f = await full.run(r => r.still(t)); (full as any).walked = t
      await this.host.device.queue.onSubmittedWorkDone(); this.fullCost = performance.now() - t0
      if (off()) return
      this.shown = full; this.redraw(); this.on.frame(f)
    } catch (e: any) { if (!(e instanceof Gone) && !off()) this.on.fault({ message: e.message, stack: e.stack }) }
    finally { if (id === this.refineId) { this.refining = false; this.on.state() } }
  }
}
