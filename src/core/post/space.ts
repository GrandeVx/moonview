// Bending space and time: lenses, mirrors, displacement, feedback, wet floors, and the generic `paint` pass.
import type { Ctx } from '../engine.ts'
import type { Frame, PostDef, PostRT, RGB } from '../types.ts'
import { src as wrap } from '../gpu.ts'
import { ev, type Sig } from '../signal.ts'
import { at, EDGE, INPUTS, mk, pass, Targets, type Center, type Edge, type Fx } from './kit.ts'
import { MoonError } from '../gpu.ts'

// anti-aliased image warp: `fn _map(xy)->vec2f` gives the source position. One sharp cubic tap where the image is not
// minified, a 4×4 supersample where it is.
const WARP = /* wgsl */ `
fn _warped(xy:vec2f,m:f32)->vec4f{ let q=_map(xy); let e=max(length(_map(xy+vec2f(1.,0.))-q),length(_map(xy+vec2f(0.,1.))-q));
  if(e<1.3){ if(all(q>=vec2f(1.))&&all(q<=G.res.xy-1.)){ return _cubic(_src,q); } return _edge(_src,q,m); }
  var s=vec4f(0.); for(var i=0;i<16;i++){ s+=_edge(_src,_map(xy+(vec2f(f32(i&3),f32(i>>2))-1.5)*.25),m); } return s/16.; }`

export interface LensOpts extends Fx {
  /** `[x,y]` stage units or `[x,y,z]` world point */ center?: Center
  /** stage units: Einstein radius (gravity), ball radius (glass), distance left undistorted (fisheye). Default 0.35 (fisheye 1) */ radius?: Sig
  /** 1 = physical (default). Negative fisheye = pincushion */ strength?: Sig
  /** 'gravity' black hole: light bends around, Einstein ring, dark core · 'glass' solid refracting ball · 'fisheye' whole frame bulges */ kind?: 'gravity' | 'glass' | 'fisheye'
  /** gravity: size of the black core relative to radius (default 0.5) */ core?: Sig
  /** glass: colour dispersion 0..1 (default 0) */ chroma?: Sig
}
/** Refraction of everything drawn below: gravitational lens, glass ball or fisheye. */
export function lens(o: LensOpts = {}): PostDef {
  const kind = o.kind ?? 'gravity'
  const map = {
    gravity: 'let r2=max(dot(p,p),1e-3); return o_c.xy+p*(1.-o_strength*o_c.z*o_c.z/r2);',
    glass: 'let q=p/o_c.z; let r2=dot(q,q); if(r2>=.9998){return xy;} let n=vec3f(q,sqrt(1.-r2)); let r=refract(vec3f(0.,0.,-1.),n,1./(1.+.45*_ior)); return xy+r.xy/max(-r.z,.12)*(n.z+1.)*o_c.z*o_strength;',
    fisheye: 'let r2=dot(p,p)/(o_c.z*o_c.z); return o_c.xy+p*(1.+.35*o_strength*r2)/(1.+.35*o_strength);',
  }[kind]
  const body = {
    gravity: `c=_warped(xy,1.); let r=length(xy-o_c.xy)/max(o_c.z,1e-3); c=vec4f(c.rgb*smoothstep(o_core,o_core*1.12+2./max(o_c.z,1.),r),c.a);`,
    glass: `let q=(xy-o_c.xy)/max(o_c.z,1e-3); let r=length(q); let m=clamp((1.-r)*o_c.z+.5,0.,1.); if(m>0.){ var g=_warped(xy,2.);
  if(o_chroma>0.){ _ior=1.-.05*o_chroma; g.r=_warped(xy,2.).r; _ior=1.+.05*o_chroma; g.b=_warped(xy,2.).b; }
  let z=sqrt(max(0.,1.-r*r)); let F=.04+.96*pow(1.-z,5.); let refl=_edge(_src,o_c.xy+q*o_c.z*(1.+3.*r),2.); c=mix(src0,g*(1.-F)*(1.-.35*pow(r,8.))+refl*F*.8,m); }`,
    fisheye: 'c=_warped(xy,1.);',
  }[kind]
  return pass(`lens.${kind}`, 'hdr', o, { 'c:3': (f: Frame) => { const c = at(o.center, f); return [c[0], c[1], Math.max(1e-3, ev(o.radius ?? (kind === 'fisheye' ? 1 : 0.35), f)) * f.cam.pxScale] }, strength: o.strength ?? 1, core: o.core ?? 0.5, chroma: o.chroma ?? 0 }, body, { fns: `var<private> _ior:f32=1.; fn _map(xy:vec2f)->vec2f{ let p=xy-o_c.xy; ${map} }${WARP}` })
}
/**
 * Move pixels around: the body rewrites `uv` (stage units, short side -1..1, y up), the position to read from.
 * `warpImage('uv += .03*vec2f(noise(vec3f(uv*3.,T)), noise(vec3f(uv*3.,T+9.)));')`. In scope: uv xy T P audio; `fns` = helper functions.
 */
export function warpImage(body: string, o: Fx & { fns?: string; edge?: Edge } = {}): PostDef {
  return pass('warpImage', 'hdr', o, {}, `c=_warped(xy,${EDGE[o.edge ?? 'mirror']}.);`, { fns: `${o.fns ? wrap('warpImage.fns', o.fns) : ''}fn _map(xy:vec2f)->vec2f{ var uv=stageUV(xy);${wrap('warpImage', body)}return _uv2xy(uv); }${WARP}` })
}
/** Kaleidoscope: `n` mirrored wedges (default 6) around `center`; `angle` rotates the pattern, `turn` rotates the image inside it (radians); `zoom` scales the source. */
export function kaleido(o: Fx & { n?: Sig; angle?: Sig; turn?: Sig; zoom?: Sig; center?: Center } = {}): PostDef {
  return pass('kaleido', 'hdr', o, { 'c:2': (f: Frame) => at(o.center, f).slice(0, 2), n: o.n ?? 6, angle: o.angle ?? 0, turn: o.turn ?? 0, zoom: o.zoom ?? 1 }, 'c=_warped(xy,2.);', { fns: `
fn _map(xy:vec2f)->vec2f{ let p=(xy-o_c)*vec2f(1.,-1.); let w=PI/max(o_n,.5); var a=atan2(p.y,p.x)-o_angle; a=a-2.*w*floor(a/(2.*w)); a=abs(a-w)+o_turn; return o_c+length(p)/o_zoom*vec2f(cos(a),-sin(a)); }${WARP}` })
}
/** Mirror the frame. axis 'x' copies left → right, 'y' top → bottom, 'xy' both, '-x' / '-y' the other half. `at` shifts the axis (stage units). */
export function mirror(o: Fx & { axis?: 'x' | 'y' | 'xy' | '-x' | '-y'; at?: Sig } = {}): PostDef {
  const a = o.axis ?? 'x', s = a[0] === '-' ? -1 : 1
  return pass('mirror', 'hdr', o, { at: o.at ?? 0 }, 'c=_warped(xy,2.);', { fns: `fn _map(xy:vec2f)->vec2f{ var uv=stageUV(xy); ${a.includes('x') ? `uv.x=o_at-${s}.*abs(uv.x-o_at);` : ''} ${a.includes('y') ? `uv.y=o_at+${s}.*abs(uv.y-o_at);` : ''} return _uv2xy(uv); }${WARP}` })
}
/** Refract the image through a named layer: its brightness is a height map, `amount` design px of shift per unit slope over `size` px (default 60 / 6). */
export function displace(o: Fx & { by: string; amount?: Sig; size?: Sig }): PostDef {
  return pass('displace', 'hdr', o, { amount: o.amount ?? 60, size: o.size ?? 6 }, 'c=_warped(xy,2.);', { inputs: [o.by], fns: `
fn _h(p:vec2f)->f32{ let l=_lum(tx_${o.by}(p).rgb); return l/(1.+l); }
fn _map(xy:vec2f)->vec2f{ let e=max(.75,o_size*px); var g=vec2f(0.); for(var i=0;i<28;i++){ let r=sqrt((f32(i)+.5)/28.); let d=cs(f32(i)*2.39996); g+=d*r*_h(xy+d*r*e*1.3); } return xy+g*.107*o_amount*px; }${WARP}` })
}
/** Lens dispersion: colours separate towards the frame edges by `amount` design px (default 6), as a continuous spectrum rather than three ghosts. */
export function chroma(o: Fx & { amount?: Sig; center?: Center } = {}): PostDef {
  return pass('chroma', 'hdr', o, { amount: o.amount ?? 6, 'c:2': (f: Frame) => at(o.center, f).slice(0, 2) }, /* wgsl */ `
  let d=xy-o_c; let R=length(G.res.xy)*.5; let v=d*length(d)/(R*R)*o_amount*px; var s=vec3f(0.); var w=vec3f(0.); let n=i32(clamp(length(v)*2.+3.,3.,24.));
  for(var i=0;i<n;i++){ let k=(f32(i)+.5)/f32(n)*2.-1.; let g=vec3f(max(0.,-k),1.-abs(k),max(0.,k))+.02; s+=_at(_src,xy+v*k).rgb*g; w+=g; } c=vec4f(s/w,src0.a);`)
}

// ---- paint -------------------------------------------------------------------------------------------------
export interface PaintOpts extends Fx {
  /** helper WGSL functions */ fns?: string
  /** names of layers readable as tx_<name>(xy)->vec4f */ inputs?: string[]
  /** seconds of history: enables `prev(xy)->vec4f`, this pass's own previous frame (feedback, trails, reaction…) */ memory?: number
}
/**
 * Your own fullscreen pass. In scope: uv (stage units, short side -1..1, y up) · xy (pixels) · px (pixels per design px) ·
 * img(xy)->vec4f the image so far · T · P.* · audio · the maths prelude. Write to `col` (vec3f, starts as the current pixel) and optionally `a`.
 * `paint('col += .5*img(xy+vec2f(0.,40.*px)).rgb;')`
 */
export function paint(body: string, o: PaintOpts = {}): PostDef {
  return { kind: 'paint', space: o.space ?? 'hdr', memory: o.memory, async create(ctx: Ctx): Promise<PostRT> {
    const names = o.inputs ?? [], mem = !!o.memory, H = new History(ctx)
    const p = await mk(ctx, 'paint', ['mix'], ['_src', ...names.map(n => `_t_${n}`), ...(mem ? ['_prev'] : [])], `let _c=textureLoad(_src,vec2i(xy),0); var col=_c.rgb; var a=_c.a; let uv=stageUV(xy);${wrap('paint', body)}return clamp(mix(_c,vec4f(col,a),o_mix),vec4f(-6e4),vec4f(6e4));`, { fns: `${INPUTS(names)}${mem ? 'fn prev(xy:vec2f)->vec4f{ return _at(_prev,xy); }' : ''}${o.fns ? wrap('paint.fns', o.fns) : ''}` })
    return { render(_e, f, s, d) {
      const t = [s, ...names.map(n => ctx.layerTex(n))], v = { mix: ev(o.mix ?? 1, f) }
      if (!mem) return p.draw(0, d, v, ...t)
      H.advance(f); p.draw(0, H.now, v, ...t, H.prev); ctx.enc.copyTextureToTexture({ texture: H.now }, { texture: d }, [ctx.W, ctx.H])
    }, reset: () => H.reset(), dispose() { p.dispose(); H.dispose() } }
  } }
}
/** a pair of frames that knows about time: seeking resets it, redrawing the same instant does not advance it */
class History {
  ctx: Ctx; tg: Targets; k = 0; t = NaN; dt = 0; dirty = true
  constructor(ctx: Ctx) { this.ctx = ctx; this.tg = new Targets(ctx) }
  get now() { return this.tg.get(this.k ? 'h.a' : 'h.b') }
  get prev() { return this.tg.get(this.k ? 'h.b' : 'h.a') }
  /** resetAt: hard cuts, seconds */
  advance(f: Frame, resetAt: number[] = []) {
    const d = f.t - this.t
    if (!(Math.abs(d) < 1e-6)) { // a new instant
      const cut = [...resetAt, ...f.cuts].some(c => this.t < c - 1e-6 && f.t >= c - 1e-6)
      if (!(d > 0 && d < 0.5) || cut) this.dirty = true
      this.dt = this.dirty ? 1 / f.fps : d; this.k ^= 1; this.t = f.t
    }
    if (this.dirty) { this.ctx.enc.beginRenderPass({ colorAttachments: [{ view: this.prev.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }).end(); this.dirty = false }
  }
  reset() { this.t = NaN; this.dirty = true }
  dispose() { this.tg.dispose() }
}

export interface FeedbackOpts extends Fx {
  /** half-life of the trail, seconds (default 0.25). Independent of the frame rate */ decay?: Sig
  /** scale per second: 2 = echoes fly outwards doubling each second, 0.5 = recede into a tunnel (default 1) */ zoom?: Sig
  /** rotation of the echoes, radians per second */ rotate?: Sig
  /** drift of the echoes, design px per second [x, y up] */ shift?: Sig<[number, number]>
  /** centre of zoom and rotation */ center?: Center
  /** WGSL body writing `vel` (vec2f, stage units per second): a flow that carries the trails. `'vel = .25*curl(vec3f(uv*2.,T*.3)).xy;'` */ warp?: string
  /** helper functions for warp */ fns?: string
  /** diffusion of the trails, design px per √second: smoke instead of ghosts (default 0) */ diffuse?: Sig
  /** 'max' trails as bright as what drew them, static parts unchanged (default) · 'add' light piles up · 'over' long exposure (moving things turn into ghosts) */ mode?: 'max' | 'add' | 'over'
  /** strength of the trail, 0..1 (default 1) */ trail?: Sig
  /** tint multiplied into the trail each half-life, e.g. [1,.9,.8] */ tint?: Sig<RGB>
  /** also wipe the memory at these times (camera/scene `cuts` always do) */ resetAt?: number[]
  /** seconds of preroll before a still (default 7 half-lives, at most 6 s) */ memory?: number
}
/** Temporal feedback: what was on screen persists, decays and drifts. Trails, infinite tunnels, smoke. For fast objects set the scene's `shutter: 1`, so that the trail has no gaps. */
export function feedback(o: FeedbackOpts = {}): PostDef {
  const mode = o.mode ?? 'max'
  return { kind: 'feedback', space: o.space ?? 'hdr', memory: o.memory ?? (typeof (o.decay ?? 0.25) === 'number' ? Math.min(6, 7 * Number(o.decay ?? 0.25)) : 3), async create(ctx: Ctx): Promise<PostRT> {
    const H = new History(ctx)
    const p = await mk(ctx, 'feedback', ['c:2', 'dt', 'k:3', 'zoom', 'rot', 'shift:2', 'dif', 'gain'], ['_src', '_prev'], /* wgsl */ `
  let fl=_flow(stageUV(xy))*vec2f(1.,-1.)*C.e.z+o_shift*vec2f(1.,-1.)*px; let b=_back(xy,fl,1.); let inside=clamp(min(b,G.res.xy-b)+.5,vec2f(0.),vec2f(1.));
  var h=_cubic(_prev,b); if(o_dif>.01){ let e=o_dif; h=h*.5+(_at(_prev,b+vec2f(e,0.))+_at(_prev,b-vec2f(e,0.))+_at(_prev,b+vec2f(0.,e))+_at(_prev,b-vec2f(0.,e)))*.125; }
  h*=vec4f(o_k,o_k.y)*inside.x*inside.y;
  // new light is swept along the flow for the length of the frame, so echoes merge into continuous sheets
  let n=i32(clamp(ceil(length(b-xy)/.8),1.,24.)); var s=textureLoad(_src,vec2i(xy),0);
  if(n>1){ var m=vec4f(0.); for(var i=0;i<n;i++){ let j=f32(i)/f32(n); let v=_edge(_src,_back(xy,fl,j),1.)*vec4f(pow(o_k,vec3f(j)),pow(o_k.y,j)); ${mode === 'max' ? 'm=max(m,v);' : 'm+=v/f32(n);'} } s=m; }
  ${{ max: 'return max(s,h);', add: 'return min(vec4f(s.rgb*o_gain+h.rgb,max(s.a,h.a)),vec4f(6e4));', over: 'return s*(1.-o_k.y)+h;' }[mode]}`, { fns: `${o.fns ? wrap('feedback.fns', o.fns) : ''}fn _back(p:vec2f,v:vec2f,j:f32)->vec2f{ return o_c+rot(p-v*o_dt*j-o_c,o_rot*o_dt*j)/pow(max(o_zoom,1e-3),o_dt*j); }
fn _flow(uv:vec2f)->vec2f{ var vel=vec2f(0.);${o.warp ? wrap('feedback.warp', o.warp) : ''}return vel; }` })
    const fin = await mk(ctx, 'feedback.mix', ['m', 'trail'], ['t', 'h'], `let s=textureLoad(t,vec2i(xy),0); let h=textureLoad(h,vec2i(xy),0); return mix(s,${mode === 'max' ? 'max(s,h*o_trail)' : 'mix(s,h,o_trail)'},o_m);`)
    return { render(_e, f, src, dst) {
      H.advance(f, o.resetAt); const dt = H.dt, k = 2 ** (-dt / Math.max(1e-3, ev(o.decay ?? 0.25, f))), tint = ev(o.tint ?? [1, 1, 1], f) as number[], hl = dt / Math.max(1e-3, ev(o.decay ?? 0.25, f))
      p.draw(0, H.now, { 'c:2': at(o.center, f).slice(0, 2), dt, 'k:3': tint.map(x => k * x ** hl), zoom: ev(o.zoom ?? 1, f), rot: ev(o.rotate ?? 0, f), 'shift:2': ev(o.shift ?? [0, 0], f), dif: ev(o.diffuse ?? 0, f) * ctx.px * Math.sqrt(dt) * 2, gain: Math.min(1, dt * 30) }, src, H.prev)
      fin.draw(0, dst, { m: ev(o.mix ?? 1, f), trail: ev(o.trail ?? 1, f) }, src, H.now)
    }, reset: () => H.reset(), dispose() { p.dispose(); fin.dispose(); H.dispose() } }
  } }
}

export interface ReflectOpts extends Fx {
  /** the waterline: stage height (short side -1..1, y up) or a world point `[x,y,z]` on the floor. Default -0.5 */ y?: Sig<number | number[]>
  /** reflectivity (default 0.5) */ amount?: Sig
  /** roughness of the floor: vertical smear grows with distance from the line (default 0.25; 0 = mirror, 1 = wet asphalt at night) */ blur?: Sig
  /** size of the moving ripples (default 0.3) */ ripple?: Sig
  /** distance over which the reflection fades, stage units (default 1) */ fade?: Sig
  /** vertical stretch of the mirrored image (default 1.2) */ stretch?: Sig
  /** how much of the original light under the line is kept, 0..1 (default 1) */ keep?: Sig
}
/** Wet floor: mirrors what is above a line, smeared vertically and broken by ripples. */
export function reflect(o: ReflectOpts = {}): PostDef {
  return { kind: 'reflect', space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx)
    const flip = await mk(ctx, 'reflect.flip', ['y', 'ripple', 'stretch'], ['t'], /* wgsl */ `
  let d=xy.y-o_y; if(d<-1.){return vec4f(0.);} let u=C.e.z; let dn=max(d,0.)/u; let z=1./(dn+.12); let fp=vec2f((xy.x-C.e.x)/u*z,z*2.2);
  let n1=noise(vec3f(fp.x*2.,fp.y*3.+T*.5,T*.7)); let n2=noise(vec3f(fp.x*5.+7.,fp.y*8.-T*.8,T*1.1+3.));
  let o2=vec2f(n1*.05+n2*.03,n2*.22+n1*.3)*o_ripple*min(dn,.8)*u; return _edge(t,vec2f(xy.x+o2.x,o_y-(max(d,0.)+o2.y)/o_stretch),1.);`)
    const smear = await mk(ctx, 'reflect.smear', ['y', 'k', 'base', 'h'], ['t'], /* wgsl */ `
  let d=xy.y-o_y; if(d<-1.){return vec4f(0.);} let e=(o_k*max(d,0.)+o_base)*.36; var s=vec4f(0.); var w=0.;
  for(var i=-6;i<=6;i++){ let x=f32(i); let q=xy+select(vec2f(0.,x*e),vec2f(x*e,0.),o_h>.5); if(q.y>=o_y-1.){ let g=exp(-x*x*.065); s+=_edge(t,q,1.)*g; w+=g; } } return s/max(w,1e-4);`)
    const fin = await mk(ctx, 'reflect.mix', ['y', 'amount', 'fade', 'keep'], ['t', 'r'], /* wgsl */ `
  let c=textureLoad(t,vec2i(xy),0); let d=xy.y-o_y; let m=smoothstep(-.5,.5+3.*px,d); return vec4f(c.rgb*mix(1.,o_keep,m)+_at(r,xy).rgb*o_amount*m*exp(-max(d,0.)/max(o_fade*C.e.z,1.)),c.a);`)
    return { render(_e, f, src, dst) {
      const v = ev(o.y ?? -0.5, f), y = at(Array.isArray(v) ? v : [0, v], f)[1], B = Math.max(0, ev(o.blur ?? 0.25, f)), amount = ev(o.amount ?? 0.5, f) * ev(o.mix ?? 1, f), keep = 1 - (1 - ev(o.keep ?? 1, f)) * ev(o.mix ?? 1, f)
      let a = tg.get('r.a'), b = tg.get('r.b')
      flip.draw(0, a, { y, ripple: ev(o.ripple ?? 0.3, f), stretch: Math.max(0.05, ev(o.stretch ?? 1.2, f)) }, src)
      if (B > 0) [[0.045, 0], [0.13, 0], [0.38, 0], [0.05, 1]].forEach(([s, h], i) => { smear.draw(i, b, { y, k: B * s * 1.1, base: B * s * 30 * ctx.px, h }, a); [a, b] = [b, a] })
      fin.draw(0, dst, { y, amount, fade: ev(o.fade ?? 1, f), keep }, src, a)
    }, dispose() { for (const p of [flip, smear, fin]) p.dispose(); tg.dispose() } }
  } }
}

export interface Inset {
  /** what is looked at: stage [x, y] or world [x, y, z] */ from: Center
  /** where the window goes (its centre). Default: stays on `from` */ to?: Center
  /** window, design px. Default [220, 220] */ size?: Sig<[number, number]>
  /** magnification (default 2) */ zoom?: Sig
  /** 1 = negative */ invert?: Sig
  /** design px the colours come apart (default 0) */ fringe?: Sig
  /** opacity 0..1; animate it to open and close */ on?: Sig
  /** hairline around it, opacity (default 0.8) */ line?: Sig
}
/** Windows cut out of the picture: magnified, negative, with split colours, moved elsewhere. At most 12. */
export function insets(list: Inset[], o: Fx = {}): PostDef {
  if (!list.length || list.length > 12) throw new MoonError('insets: 1 to 12 windows')
  const opts: Record<string, (f: Frame) => any> = {}; list.forEach((w, i) => { opts[`a${i}:4`] = f => [...at(w.from, f).slice(0, 2), ...at(w.to ?? w.from, f).slice(0, 2)]; opts[`b${i}:4`] = f => { const s = ev(w.size ?? [220, 220], f); return [s[0] / 2 * f.px, s[1] / 2 * f.px, ev(w.zoom ?? 2, f), at(w.from, f)[2] * ev(w.on ?? 1, f)] }; opts[`d${i}:3`] = f => [ev(w.invert ?? 0, f), ev(w.fringe ?? 0, f) * f.px, ev(w.line ?? 0.8, f)] })
  return pass('insets', 'display', o, opts, list.map((_, i) => /* wgsl */ `
  { let e=o_b${i}.xy-abs(xy-o_a${i}.zw); if(o_b${i}.w>.001&&min(e.x,e.y)>-1.){ let q=(xy-o_a${i}.zw)/max(o_b${i}.z,.05)+o_a${i}.xy; let s=vec2f(o_d${i}.y/max(o_b${i}.z,.05),0.);
    var w=_cubic(_src,q).rgb; if(o_d${i}.y>.01){ w=vec3f(_edge(_src,q-s,2.).r,w.g,_edge(_src,q+s,2.).b); } w=mix(w,1.-w,o_d${i}.x); let ln=1.-smoothstep(.5,1.5,abs(min(e.x,e.y)-.5*px)/max(px,1.)); w=mix(w,mix(vec3f(1.),vec3f(0.),0.),ln*o_d${i}.z);
    c=vec4f(mix(c.rgb,w,sat(min(e.x,e.y)+1.)*o_b${i}.w),c.a); } }`).join(''))
}
/**
 * Pixel stretch: past a line, the pixels lying on it are pulled out to the edge. `at` = where the line is (stage units), `dir` 'right' 'left' 'up' 'down',
 * `length` how far it pulls before the picture comes back (stage units, default all the way), `wave` bends the line.
 */
export const stretch = (o: Fx & { at?: Sig; dir?: 'right' | 'left' | 'up' | 'down'; length?: Sig; wave?: Sig } = {}) => {
  const d = o.dir ?? 'right', v = d === 'up' || d === 'down', s = d === 'right' || d === 'up' ? 1 : -1
  return pass('stretch', 'display', o, { at: o.at ?? 0, length: o.length ?? 99, wave: o.wave ?? 0 }, /* wgsl */ `
  let u=stageUV(xy); let a=${v ? 'u.y' : 'u.x'}*${s}.; let b=${v ? 'u.x' : 'u.y'}; let l=o_at*${s}.+o_wave*noise(vec3f(b*2.5,T*.4,1.)); let over=a-l; if(over>0.){ var q=u; let back=max(0.,over-o_length); ${v ? 'q.y' : 'q.x'}=(l+back)*${s}.; c=_at(_src,_uv2xy(q)); }`)
}
