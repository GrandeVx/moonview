// Film: several scenes on one timeline, with transitions, one soundtrack, and optional post/HUD over the whole.
// A sequence is itself a scene with a single layer that renders its shots, so it works wherever a scene does.
import { Engine, type Ctx, type EngineOpts, type Host, type Renderer } from './engine.ts'
import { MoonError, src, type RasterProgram } from './gpu.ts'
import { buildAudio, silence, FEAT_RATE, STRIDE, type AudioTrack } from './audio/index.ts'
import { analyse } from './audio/analyse.ts'
import { finish } from './audio/score.ts'
import { easing, clamp, type Ease } from './signal.ts'
import type { Frame, LayerDef, SceneDef, SequenceDef } from './types.ts'

export type TransKind = 'cut' | 'fade' | 'dip' | 'flash' | 'invert' | 'zoom' | 'luma' | 'iris' | 'slide' | 'noise' | 'glitch' | 'radial' | 'light' | 'blur' | 'spin'
export interface Trans {
  /** how this shot arrives, or a custom WGSL body: A(uv) B(uv) → vec3f (display colours, outgoing / incoming; uv 0..1 y down), k 0..1, p (short side ±1, y up), e (sin πk), writes col */
  kind: TransKind | (string & {})
  /** overlap, seconds */ dur: number
  /** default 'smooth' */ ease?: Ease
  /** direction in radians (slide, luma sweep), default 0 = moves left */ angle?: number
  /** edge softness 0..1 (iris, luma, noise, radial, slide) */ soft?: number
  /** strength, 1 = default */ amount?: number
  /** centre in stage units (iris, zoom, radial, light), default [0,0] */ at?: [number, number]
  /** flash / dip colour */ color?: [number, number, number]
}
export interface Shot {
  scene: SceneDef
  /** seconds on screen including its transitions. Default: the rest of the scene */ dur?: number
  /** start inside the scene, seconds */ from?: number
  /** transition INTO this shot (the first shot arrives from black) */ trans?: Trans
}
export type SequenceOpts = Partial<Pick<SceneDef, 'title' | 'fps' | 'format' | 'audio' | 'post' | 'hud' | 'params' | 'look' | 'memory' | 'seed'>> & {
  /** with `audio`: how much of the shots' own sound stays under it, 0..1 (default 0) */ keep?: number
}

const BODY: Record<string, string> = {
  cut: 'col=B(uv);',
  fade: 'col=enc(mix(lin(A(uv)),lin(B(uv)),k));',
  dip: 'let g=O[2].rgb; col=mix(mix(A(uv),g,sat(k*2.)),mix(g,B(uv),sat(k*2.-1.)),step(.5,k));',
  flash: 'let g=O[2].rgb; let fl=exp(-pow((k-.32)/.16,2.)*select(1.,.16,k>.32))*amt; let a=select(B(uv),A(uv),k<.32); col=enc(mix(lin(a)*(1.+3.*fl),g,sat(fl)));',
  invert: 'let a=select(B(uv),A(uv),k<.5); let v=ss(.02,.14,.5-abs(k-.5))*amt; col=mix(a,1.-a,sat(v));',
  zoom: `let c=uvOf(at); let za=1./(1.+7.*amt*k*k*k); let zb=1.+1.6*amt*(1.-k)*(1.-k); var a=vec3f(0.); var b=vec3f(0.); let r=h4(u32(xy.x)+u32(xy.y)*8192u,3u).x;
  for(var j=0;j<14;j++){ let q=1.-e*.16*amt*(f32(j)+r)/14.; a+=lin(A(c+(uv-c)*za*q)); b+=lin(B(c+(uv-c)*zb*q)); } col=enc(mix(a,b,ss(.35,.75,k))/14.);`,
  luma: 'let a=A(uv); let b=B(uv); let m=dot(b,vec3f(.3,.59,.11)); let g=1.-pow(m,.45); let d=ss(g*(1.-soft*.5)-.001,g*(1.-soft*.5)+soft*.5+.001,k*1.001); col=enc(mix(lin(a)*(1.-k*k),lin(b),d)+lin(b)*d*(1.-d)*2.*amt);',
  iris: 'let R=length(vec2f(ASP))*1.02+length(at); let d=length(p-at)-k*R; let m=1.-ss(-soft*.4-.003,.003,d); let rim=exp(-abs(d)*60.)*e*.8*amt; col=mix(A(uv),B(uv),m)+rim;',
  slide: 'let dr=vec2f(cos(ang),sin(ang)); let o=vec2f(dr.x,-dr.y); let q=uv+o*k; var a=vec3f(0.); for(var j=0;j<10;j++){ let o2=o*(f32(j)/10.-.5)*e*.07*amt; let q2=q+o2; let i2=all(q2>=vec2f(0.))&&all(q2<=vec2f(1.)); a+=select(lin(B(q2-o)),lin(A(q2)),i2); } col=enc(a/10.);',
  noise: 'let g=sat(.5+1.15*fbm(vec3f(p*2.3,4.),5)+.15*fbm(vec3f(p*14.,1.),3)); let s=.02+soft*.25; let t=k*(1.+2.*s)-s; let m=ss(-s,s,t-g); let rim=exp(-pow((t-g)/(s*.55),2.))*e; col=mix(A(uv),B(uv),m)+rim*amt*.9*mix(A(uv),B(uv),.5)+rim*.12*amt;',
  glitch: `let fr=floor(k*14.); let hb=h4(u32(floor(uv.y*(9.+floor(h1(u32(fr)*7u+1u)*26.))))+u32(fr)*917u,5u); let on=step(1.-e*.85*amt,hb.x); let bl=h4(u32(floor(uv.x*12.))+u32(floor(uv.y*20.))*64u+u32(fr)*4001u,6u); let sh=(hb.y-.5)*.34*on*e*amt; let sw=step(bl.x,ss(.18,.82,k)); let q=vec2f(fract(uv.x+sh),uv.y); let ca=vec2f(.012*e*amt*(.3+on),0.);
  let a=vec3f(A(q+ca).r,A(q).g,A(q-ca).b); let b=vec3f(B(q+ca).r,B(q).g,B(q-ca).b); col=mix(a,b,sw); col=mix(col,1.-col,step(.965,bl.y)*step(.1,e)); col*=1.-.25*e*step(.5,fract(xy.y/(3.*G.res.z)*.5));`,
  radial: 'let d=p-at; let an=fract(atan2(d.x,d.y)/TAU+1.+ang/TAU); let t=k*(1.+soft*.3)-soft*.3; let m=1.-ss(t,t+soft*.3+.0008,an); let rim=exp(-abs(an-k)*220.)*e*amt; col=mix(A(uv),B(uv),m)+rim*.7;',
  light: `var a=vec3f(0.); var b=vec3f(0.); let r=h4(u32(xy.x)+u32(xy.y)*8192u,u32(G.misc.x)).x; let R=.16*e*amt*vec2f(1./max(G.res.w,1.),min(G.res.w,1.)); for(var j=0;j<28;j++){ let t=(f32(j)+r)/28.; let o=t*t*cs((f32(j)+r)*2.39996)*R; let ww=1.-.6*t; a+=lin(A(uv+o))*ww; b+=lin(B(uv+o))*ww; } a/=28.*.7; b/=28.*.7;
  let sa=mix(lin(A(uv)),a,.75*e); let sb=mix(lin(B(uv)),b,.75*e); let ka=1.-ss(.25,1.,k); let kb=ss(0.,.75,k); let L=(sa*ka+sb*kb)*(1.+1.1*e*amt); col=enc(L);`,
  blur: 'var a=vec3f(0.); let r=h4(u32(xy.x)+u32(xy.y)*8192u,9u).x; let R=.09*e*amt*vec2f(1./max(G.res.w,1.),min(G.res.w,1.)); for(var j=0;j<32;j++){ let t=(f32(j)+r)/32.; let o=sqrt(t)*cs((f32(j)+r)*2.39996)*R; a+=mix(lin(A(uv+o)),lin(B(uv+o)),k); } col=enc(a/32.);',
  spin: 'var a=vec3f(0.); let r=h4(u32(xy.x)+u32(xy.y)*8192u,9u).x; for(var j=0;j<16;j++){ let w=((f32(j)+r)/16.-.5)*e*.35*amt; let qa=rot(p-at,k*k*2.2*amt+w)*(1.-.35*k)+at; let qb=rot(p-at,-(1.-k)*(1.-k)*2.2*amt+w)*(1.+.35*(1.-k))+at; a+=mix(lin(A(uvOf(qa))),lin(B(uvOf(qb))),ss(.35,.65,k)); } col=enc(a/16.);',
}

/** names of the built-in transitions */
export const TRANSITIONS = Object.keys(BODY)

/** Cut scenes into a film. `sequence([{scene:a, dur:4}, {scene:b, dur:3, trans:{kind:'light', dur:.6}}])`. Transitions overlap the shots; sound crossfades with them unless `audio` gives one soundtrack for all (each shot then hears its own slice). */
export function sequence(shots: Shot[], o: SequenceOpts = {}): SequenceDef & SequenceOpts {
  if (!shots?.length) throw new MoonError('sequence needs at least one shot')
  const list = shots.map((s, i) => {
    if (!s?.scene?.duration || !s.scene.layers) throw new MoonError(`sequence shot ${i}: \`scene\` must be a scene({...})`)
    const from = s.from ?? 0, dur = s.dur ?? s.scene.duration - from
    if (!(dur > 0)) throw new MoonError(`sequence shot ${i}: duration is ${dur}`)
    return { ...s, from, dur }
  })
  const tl = timeline(list)
  return { fps: list[0].scene.fps, format: list[0].scene.format, ...o, shots: list as any, duration: tl[tl.length - 1].end, isSequence: true }
}
export interface TimelineShot { start: number; end: number; /** seconds of overlap with the previous shot */ over: number; from: number }
/** Where each shot sits on the film's time axis. */
export function timeline(shots: Shot[]): TimelineShot[] {
  const out: TimelineShot[] = []
  shots.forEach((s, i) => {
    const dur = s.dur ?? s.scene.duration - (s.from ?? 0), prev = out[i - 1], want = s.trans && s.trans.kind !== 'cut' ? s.trans.dur : 0
    // a transition can take at most the part of the previous shot that is not already busy arriving, and at most this whole shot
    const over = i === 0 ? Math.min(want, dur) : Math.max(0, Math.min(want, dur, prev.end - prev.start - prev.over)), start = i === 0 ? 0 : prev.end - over
    out.push({ start, end: start + dur, over, from: s.from ?? 0 })
  })
  return out
}

/** the part of a track a shot hears, in the shot's own time (t=0 at scene start) */
function sliceTrack(a: AudioTrack, offset: number, dur: number): AudioTrack {
  if (a.silent) return a
  const n = Math.ceil(dur * a.sr), o = Math.round(offset * a.sr), L = new Float32Array(n), R = new Float32Array(n), nF = Math.max(1, Math.ceil(dur * FEAT_RATE)), fo = Math.round(offset * FEAT_RATE), feats = new Float32Array(nF * STRIDE)
  for (let i = Math.max(0, -o); i < n && i + o < a.L.length; i++) { L[i] = a.L[i + o]; R[i] = a.R[i + o] }
  for (let i = Math.max(0, -fo); i < nF && i + fo < a.nFeat; i++) feats.set(a.feats.subarray((i + fo) * STRIDE, (i + fo + 1) * STRIDE), i * STRIDE)
  return { ...a, L, R, dur, feats, nFeat: nF, events: a.events.map(e => ({ ...e, t: e.t - offset })).filter(e => e.t >= 0 && e.t < dur) }
}
/** all the shots' tracks on the film's axis, equal-power crossfaded over the transitions */
function mixTracks(tr: AudioTrack[], tl: TimelineShot[], dur: number): AudioTrack {
  if (tr.every(t => t.silent)) return silence(dur)
  const sr = tr.find(t => !t.silent)!.sr, n = Math.ceil(dur * sr), L = new Float32Array(n), R = new Float32Array(n), nF = Math.ceil(dur * FEAT_RATE), feats = new Float32Array(nF * STRIDE), events: AudioTrack['events'] = []
  tr.forEach((a, i) => {
    if (a.silent) return
    const s = tl[i], next = tl[i + 1], out0 = next ? next.start : Infinity, out1 = next ? s.end : Infinity, de = 0.004
    const g = (t: number) => { let x = 1; const inD = Math.max(s.over, de), outD = Math.max(out1 - out0, de); if (i > 0 || s.over) x *= Math.sin(Math.PI / 2 * clamp((t - s.start) / inD)); if (next) x *= Math.sin(Math.PI / 2 * clamp((out0 + outD - t) / outD)); return x }
    for (let k = Math.max(0, Math.floor(s.start * sr)); k < Math.min(n, Math.ceil((s.end + de) * sr)); k++) { const j = Math.round((k / sr - s.start + s.from) * a.sr); if (j >= 0 && j < a.L.length) { const w = g(k / sr); L[k] += a.L[j] * w; R[k] += a.R[j] * w } }
    for (let k = Math.max(0, Math.floor(s.start * FEAT_RATE)); k < Math.min(nF, Math.ceil(s.end * FEAT_RATE)); k++) { const j = Math.round(k + (s.from - s.start) * FEAT_RATE), w = g(k / FEAT_RATE) ** 2; if (j >= 0 && j < a.nFeat) for (let c = 0; c < STRIDE; c++) feats[k * STRIDE + c] += a.feats[j * STRIDE + c] * w }
    for (const e of a.events) { const t = e.t - s.from + s.start; if (t >= s.start && t < s.end) events.push({ ...e, t, shot: i }) }
  })
  return { sr, L, R, dur, events: events.sort((a, b) => a.t - b.t), feats, nFeat: nF }
}

/** the film's track over the shots' own */
function over(a: AudioTrack, b: AudioTrack, keep: number, dur: number): AudioTrack {
  if (a.silent || b.silent || !(keep > 0)) return a
  const L = a.L.slice(), R = a.R.slice(); for (let i = 0; i < Math.min(L.length, b.L.length); i++) { L[i] += b.L[i] * keep; R[i] += b.R[i] * keep }
  finish(L, R, { normalise: false, peak: 0.95 }); const an = analyse(L, R, a.sr, dur, { bpm: a.bpm })
  return { ...a, L, R, feats: an.feats, nFeat: an.nFeat, events: [...a.events, ...b.events].sort((x, y) => x.t - y.t) }
}

/** the one layer of a sequence: renders the live shots and blends them */
function film(shots: Shot[], tl: TimelineShot[], tracks: AudioTrack[], host: Host, o: EngineOpts): LayerDef {
  return { kind: 'film', blend: 'add', async create(ctx: Ctx) {
    interface Live { ready: Promise<Engine>; last: number; /** its first frame is already drawn */ warm?: boolean }
    const live = new Map<number, Live>(), progs = new Map<string, RasterProgram>(), U = ctx.gpu.uniform(64), black = ctx.gpu.tex(1, 1, 'rgba8unorm', 'black')
    const drop = (k: number, l: Live) => { live.delete(k); l.ready.then(r => r.dispose(), () => {}) }
    /** compile a shot. Ahead of time also bring its simulations to its first frame on the film's grid, so that the cut finds it ready */
    const prepare = (i: number, ahead = false) => {
      const have = live.get(i); if (have) return have
      const s: Live = { ready: Engine.create(host, shots[i].scene, { ...o, fps: ctxFps(o, shots), audio: tracks[i] }), last: -9 }; live.set(i, s)
      if (ahead) { const fps = ctxFps(o, shots), t = Math.ceil(tl[i].start * fps - 1e-6) / fps, lt = t - tl[i].start + tl[i].from; s.ready = s.ready.then(async r => { await r.still(lt); s.last = lt; s.warm = true; return r }) }
      s.ready.catch(() => {}); return s // a failure is reported by whoever waits for the shot
    }
    const prog = async (kind: string) => {
      let p = progs.get(kind); if (p) return p
      if (!BODY[kind] && !/[=;]/.test(kind)) throw new MoonError(`unknown transition "${kind}" — ${Object.keys(BODY).join(', ')}, or a WGSL body`)
      const c = (v: string, t: string) => `fn ${v}(q:vec2f)->vec3f{ return textureSampleLevel(${t},LIN,q,0.).rgb; }`
      p = await ctx.gpu.raster(`transition ${BODY[kind] ? kind : 'custom'}`, [{ name: 'tA', as: 'tex' }, { name: 'tB', as: 'tex' }, { name: 'O', as: 'uniform:array<vec4f,4>' }], `${c('A', 'tA')}${c('B', 'tB')}
fn lin(c:vec3f)->vec3f{ return c*c; } fn enc(c:vec3f)->vec3f{ return sqrt(max(c,vec3f(0.))); }
fn asp()->vec2f{ return vec2f(max(1.,G.res.w),max(1.,1./G.res.w)); }
/** stage units → uv */
fn uvOf(p:vec2f)->vec2f{ return p/asp()*vec2f(.5,-.5)+.5; }
fn fs(xy:vec2f,uv:vec2f)->vec4f{ begin(0.); let k=O[0].x; let amt=O[0].y; let soft=O[0].z; let ang=O[0].w; let at=O[1].xy; let ASP=asp(); let p=(uv-.5)*vec2f(2.,-2.)*ASP; let e=sin(PI*k); var col=vec3f(0.);
${BODY[kind] ?? src('transition', kind)}
  return vec4f(clamp(col,vec3f(0.),vec3f(1.)),0.); }`)
      progs.set(kind, p); return p
    }
    const shoot = async (i: number, t: number) => {
      const s = prepare(i), r = await s.ready
      const lt = t - tl[i].start + tl[i].from, step = lt - s.last, drawn = s.warm && Math.abs(step) < 1e-6; s.warm = false; if (drawn) return r.out
      // playing on → next frame; jumping → let feedback effects build up their history
      await (step > -1e-6 && step < 1.6 / r.fps ? r.frame(lt) : r.still(lt)); s.last = lt
      return r.out
    }
    return {
      async render(_e, f: Frame, target) {
        const t = f.t, i = shotAt(tl, t), s = tl[i], tr = shots[i].trans, x = s.over > 0 ? (t - s.start) / s.over : 1, mixing = x < 1 && !!tr
        for (const [k, l] of live) if (k !== i && k !== i + 1 && !(mixing && k === i - 1)) drop(k, l)
        const b = await shoot(i, t); if (tl[i + 1] && tl[i + 1].start - t < 3) prepare(i + 1, true)
        if (!mixing) { const p = await prog('cut'); p.draw(ctx.enc, p.bind(b, b, U), target); return }
        const a = i > 0 ? await shoot(i - 1, t) : black, p = await prog(tr!.kind), c = tr!.color ?? (tr!.kind === 'dip' ? [0, 0, 0] : [1, 1, 1])
        ctx.gpu.write(U, new Float32Array([easing(tr!.ease ?? 'smooth')(clamp(x)), tr!.amount ?? 1, tr!.soft ?? 0.3, tr!.angle ?? 0, ...(tr!.at ?? [0, 0]), 0, 0, ...c, 0, 0, 0, 0, 0]))
        p.draw(ctx.enc, p.bind(a, b, U), target)
      },
      dispose() { for (const [k, l] of live) drop(k, l); U.destroy(); black.destroy() },
    }
  } }
}
const ctxFps = (o: EngineOpts, shots: Shot[]) => o.fps ?? shots[0].scene.fps ?? 30
/** the shot arriving or playing at t (the later one during a transition) */
const shotAt = (tl: TimelineShot[], t: number) => { let i = 0; while (i + 1 < tl.length && t >= tl[i + 1].start - 1e-6) i++; return i }

const sounds = new WeakMap<object, { audio: AudioTrack; tracks: AudioTrack[] }>()
/** a scene sounds the same in every cut of the film: re-cutting does not synthesise it again */
const own = new WeakMap<object, Promise<AudioTrack>>()
const soundOf = (s: SceneDef, host: Host) => { let p = own.get(s); if (!p) { own.set(s, (p = buildAudio(s.audio as any, s.duration, host))); p.catch(() => own.delete(s)) } return p }
/** Compile a sequence. Shots compile when first needed and are released once passed. */
export async function createSequence(host: Host, def: SequenceDef & SequenceOpts, o: EngineOpts): Promise<Renderer> {
  const shots = def.shots as Shot[], tl = timeline(shots), dur = tl[tl.length - 1].end, fps = o.fps ?? def.fps ?? shots[0].scene.fps ?? 30
  let audio: AudioTrack, tracks: AudioTrack[]
  const heard = sounds.get(def) // re-opened at another size: same sound
  if (heard) ({ audio, tracks } = heard)
  else {
    const keep = def.keep ?? 0
    if (!def.audio || keep) { tracks = await Promise.all(shots.map(s => soundOf(s.scene, host))); audio = mixTracks(tracks, tl, dur) }
    if (def.audio) { const a = await buildAudio(def.audio as any, dur, host); audio = keep ? over(a, audio!, keep, dur) : a; tracks = shots.map((s, i) => sliceTrack(audio, tl[i].start - tl[i].from, Math.max(s.scene.duration, tl[i].from + tl[i].end - tl[i].start))) }
  }
  sounds.set(def, { audio: audio!, tracks: tracks! })
  const { shots: _s, isSequence: _i, keep: _k, ...rest } = def
  const outer: SceneDef = { ...rest, duration: dur, fps, shutter: 0, look: { curve: 'linear', ...def.look }, layers: [film(shots, tl, tracks!, host, { ...o, fps })] }
  const e = await Engine.create(host, outer, { ...o, fps, audio: audio! })
  e.def = Object.assign(outer, { shots, isSequence: true as const, timeline: tl })
  return e
}
/** The one entry point for hosts: a renderer for a scene or a sequence. */
export const createRenderer = (host: Host, def: any, o: EngineOpts): Promise<Renderer> => (def?.isSequence ? createSequence(host, def, o) : Engine.create(host, def, o))
