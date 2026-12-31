// Light spreading: bloom, streaks, diffraction stars, god rays, and every kind of blur. All in scene-linear light by default.
import type { Ctx } from '../engine.ts'
import type { Frame, PostDef, PostRT, RGB } from '../types.ts'
import { ev, type Sig } from '../signal.ts'
import { ADD, at, mk, Targets, WHITE, type Center, type Fx, type Pass, type Vals } from './kit.ts'

const THRESH = /* wgsl */ `
/** soft-knee bright pass, hue preserving; also kills NaN/inf */
fn _bright(c0:vec3f,t:f32,k:f32)->vec3f{ let c=clamp(c0,vec3f(0.),vec3f(3e4)); if(t<=0.){return c;} let l=max(c.x,max(c.y,c.z)); let s=clamp(l-t+k,0.,2.*k); return c*max(l-t,s*s/(4.*k+1e-5))/max(l,1e-5); }`

export interface BloomOpts extends Fx {
  /** how much glow is added (default 0.5; 0.2 barely there, 1–2 dreamy) */ strength?: Sig
  /** reach of the glow, design px (default 260) */ radius?: Sig
  /** light below this does not glow (default 0: everything does, as in a real lens) */ threshold?: Sig
  /** softness of the threshold (default half of it) */ knee?: Sig
  /** tint */ color?: Sig<RGB>
}
/** Wide creamy glow with a natural 1/r² falloff. Adds a normalised, blurred copy of the light: area light 1 glows at most `strength`. */
export function bloom(o: BloomOpts = {}): PostDef {
  return { kind: 'bloom', space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx), N = Math.max(2, Math.floor(Math.log2(Math.min(ctx.W, ctx.H) / 6)))
    const size = (i: number): [number, number] => [ctx.W / 2 ** (i + 1), ctx.H / 2 ** (i + 1)]
    const down = await mk(ctx, 'bloom.down', ['first', 'threshold', 'knee'], ['t'], /* wgsl */ `
  let e=1./vec2f(textureDimensions(t)); var s=(g(uv01,e,-1.,-1.)+g(uv01,e,1.,-1.)+g(uv01,e,-1.,1.)+g(uv01,e,1.,1.))*.125;
  s+=g(uv01,e,0.,0.)*.125+(g(uv01,e,-2.,0.)+g(uv01,e,2.,0.)+g(uv01,e,0.,-2.)+g(uv01,e,0.,2.))*.0625+(g(uv01,e,-2.,-2.)+g(uv01,e,2.,-2.)+g(uv01,e,-2.,2.)+g(uv01,e,2.,2.))*.03125;
  return vec4f(s,1.);`, { fns: `${THRESH} fn g(u:vec2f,e:vec2f,x:f32,y:f32)->vec3f{ let c=textureSampleLevel(t,LIN,u+e*vec2f(x,y),0.).rgb; if(o_first>.5){return _bright(c,o_threshold,o_knee);} return c; }` })
    const TENT = `fn tent(u:vec2f)->vec3f{ let e=1./vec2f(textureDimensions(up)); var s=vec3f(0.); for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ s+=textureSampleLevel(up,LIN,u+e*vec2f(f32(i),f32(j)),0.).rgb*f32((2-abs(i))*(2-abs(j))); } } return s/16.; }`
    const up = await mk(ctx, 'bloom.up', ['w', 'k'], ['t', 'up'], 'return vec4f(textureLoad(t,vec2i(xy),0).rgb*o_w+tent(uv01)*o_k,1.);', { fns: TENT })
    const fin = await mk(ctx, 'bloom.mix', ['strength', 'color:3'], ['t', 'up'], 'let c=textureLoad(t,vec2i(xy),0); return vec4f(c.rgb+tent(uv01)*o_color*o_strength,c.a);', { fns: TENT })
    // energy per octave, integrated over the design-px scale so that every render resolution sums to the same glow
    const weights = (R: number) => { const w = new Array(N).fill(0); let sum = 0; for (let x = 0.5; x < 11; x += 0.05) { const s = 2 ** x, d = s ** 0.3 * Math.exp(-((s / R) ** 2)); w[Math.min(N - 1, Math.max(0, Math.round(Math.log2(s * ctx.px) - 0.9)))] += d; sum += d } return w.map(x => x / sum) }
    return {
      render(_e, f, src, dst) {
        const w = weights(Math.max(2, ev(o.radius ?? 260, f)) / 2), th = ev(o.threshold ?? 0, f), strength = ev(o.strength ?? 0.5, f) * ev(o.mix ?? 1, f), D: GPUTexture[] = []
        let n = N; while (n > 2 && w[n - 1] < 1e-4) n--
        for (let i = 0; i < n; i++) { D[i] = tg.get(`bloom.d${i}`, ...size(i)); down.draw(i, D[i], { first: i ? 0 : 1, threshold: th, knee: ev(o.knee ?? th * 0.5, f) }, i ? D[i - 1] : src) }
        let u = D[n - 1]
        for (let i = n - 2; i >= 0; i--) { const t = tg.get(`bloom.u${i}`, ...size(i)); up.draw(i, t, { w: w[i], k: i === n - 2 ? w[n - 1] : 1 }, D[i], u); u = t }
        fin.draw(0, dst, { strength, 'color:3': ev(o.color ?? WHITE, f) }, src, u)
      },
      dispose() { for (const p of [down, up, fin]) p.dispose(); tg.dispose() },
    }
  } }
}

// ---- streaks ------------------------------------------------------------------------------------------------
// The light is resampled into a texture whose x axis is the streak direction (compressed ×4), so any angle stays exactly
// one pixel thin; exponential tails are built exactly from 4-tap passes at offsets 4^p (Kawase).
async function streaker(ctx: Ctx) {
  const tg = new Targets(ctx)
  const pre = await mk(ctx, 'streak.in', ['dir:2', 'size:2', 'step:2', 'threshold', 'knee'], ['t'], /* wgsl */ `
  let q=(xy-o_size*.5)*o_step; let n=vec2f(-o_dir.y,o_dir.x); let k=i32(ceil(o_step.x)); var s=vec3f(0.);
  for(var i=0;i<k;i++){ let p=G.res.xy*.5+o_dir*(q.x+((f32(i)+.5)/f32(k)-.5)*o_step.x)+n*q.y; s+=_bright(_edge(t,p,1.).rgb,o_threshold,o_knee); } return vec4f(s/f32(k),1.);`, { fns: THRESH })
  // wide lights become a sharp ridge (mean of erosions across the streak), so spikes taper instead of being bars
  const thin = await mk(ctx, 'streak.thin', ['d'], ['t'], /* wgsl */ `
  let e=1./vec2f(textureDimensions(t)); let c=textureLoad(t,vec2i(xy),0).rgb; var m=c; var s=c*.4; for(var i=0;i<6;i++){ let y=vec2f(0.,e.y*o_d*array<f32,6>(1.2,2.5,4.,6.,9.,13.)[i]); m=min(m,min(textureSampleLevel(t,LIN,uv01+y,0.).rgb,textureSampleLevel(t,LIN,uv01-y,0.).rgb)); s+=m*.25; } return vec4f(s,1.);`)
  const blur = await mk(ctx, 'streak.blur', ['stride', 'a', 'w'], ['t'], /* wgsl */ `
  var s=vec3f(0.); var w=0.; let i=vec2i(xy); for(var k=0;k<4;k++){ let x=i.x-k*i32(o_stride); let g=pow(o_a,f32(k)); w+=g; if(x>=0&&x<i32(o_w)){ s+=textureLoad(t,vec2i(x,i.y),0).rgb*g; } } return vec4f(s/w,1.);`)
  const out = await mk(ctx, 'streak.out', ['dir:2', 'size:2', 'step:2', 'gain:3', 'falloff'], ['core', 'tail'], /* wgsl */ `
  let p=xy-G.res.xy*.5; let q=vec2f(dot(p,o_dir),dot(p,vec2f(-o_dir.y,o_dir.x)))/o_step/o_size+.5;
  return vec4f(mix(textureSampleLevel(tail,LIN,q,0.).rgb,textureSampleLevel(core,LIN,q,0.).rgb,o_falloff)*o_gain,0.);`, { blend: ADD, clear: false })
  const blit = await mk(ctx, 'streak.src', [], ['t'], 'return textureLoad(t,vec2i(xy),0);')
  let kPre = 0, kBlur = 0
  return {
    start(src: GPUTexture, dst: GPUTexture) { kPre = kBlur = 0; blit.draw(0, dst, {}, src) },
    /** sides: 2 = both ways, 1 = one-sided ray */
    ray(src: GPUTexture, dst: GPUTexture, v: { angle: number; length: number; gain: number[]; falloff: number; threshold: number; knee: number; sides: 1 | 2 }) {
      const c = Math.cos(v.angle), s = -Math.sin(v.angle), ps = Math.max(1, ctx.px), da = Math.max(1, Math.round(4 * ctx.px))
      const w = Math.ceil((Math.abs(ctx.W * c) + Math.abs(ctx.H * s)) / da) + 2, h = Math.ceil((Math.abs(ctx.W * s) + Math.abs(ctx.H * c)) / ps) + 2
      const A = tg.get('streak.a', w, h), B = tg.get('streak.b', w, h), K = tg.get('streak.core', w, h)
      const geo: Vals = { 'dir:2': [c, s], 'size:2': [w, h], 'step:2': [da, ps] }
      pre.draw(kPre, B, { ...geo, threshold: v.threshold, knee: v.knee }, src); thin.draw(kPre, A, { d: ctx.px / ps }, B)
      const chain = (from: GPUTexture, L: number, end: GPUTexture) => {
        const n = Math.max(1, Math.ceil(Math.log(5 * L / da) / Math.log(4))), jobs: number[] = []
        for (let side = 0; side < v.sides; side++) for (let p = 0; p < n; p++) jobs.push((side ? -1 : 1) * 4 ** p)
        let x = from
        // ping-pong so that the last pass lands on `end`
        jobs.forEach((stride, i) => { const left = jobs.length - 1 - i, other = end === K ? B : K === from ? A : K, d = left % 2 === 0 ? end : other; blur.draw(kBlur++, d, { stride, a: Math.exp(-Math.abs(stride) * da / L), w }, x); x = d })
        return x
      }
      const L = Math.max(4, v.length) * ctx.px / 4, core = chain(A, L / 6, K), tail = chain(core, L, B)
      out.draw(kPre++, dst, { ...geo, 'gain:3': v.gain, falloff: v.falloff }, core, tail)
    },
    dispose() { for (const p of [pre, thin, blur, out, blit]) p.dispose(); tg.dispose() },
  }
}
export interface StreakOpts extends Fx {
  /** brightness (default 0.5) */ strength?: Sig
  /** half-length at which the streak has faded out, design px (default 900) */ length?: Sig
  /** radians, 0 = horizontal */ angle?: Sig
  /** only light above this streaks (default 0.8). Use 0 to smear everything */ threshold?: Sig
  /** 0 long even bar … 1 tight around the source (default 0.45) */ falloff?: Sig
  color?: Sig<RGB>
}
// a streak spreads its light over `length`; compensate half of that (in log) so length changes shape more than brightness
const gainOf = (len: number, s: number, c: number[]) => c.map(x => x * s * Math.sqrt(Math.max(4, len) / 40))
/** Anamorphic lens streak: a hair-thin line of light through every bright source. Stack two (angle 0 and π/2) for a cross. */
export function streak(o: StreakOpts = {}): PostDef {
  return { kind: 'streak', space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const S = await streaker(ctx)
    return { render(_e, f, src, dst) {
      S.start(src, dst); const length = ev(o.length ?? 900, f), threshold = ev(o.threshold ?? 0.8, f), s = ev(o.strength ?? 0.5, f) * ev(o.mix ?? 1, f)
      if (s > 1e-4) S.ray(src, dst, { angle: ev(o.angle ?? 0, f), length, threshold, knee: threshold * 0.5, falloff: ev(o.falloff ?? 0.45, f), gain: gainOf(length, s, ev(o.color ?? WHITE, f)), sides: 2 })
    }, dispose: S.dispose }
  } }
}
export interface StarOpts extends Fx {
  /** number of spikes (default 4; 6 = hexagonal iris, 5 = odd, one-sided rays) */ points?: number
  /** spike length, design px (default 320) */ length?: Sig
  /** brightness (default 0.6) */ strength?: Sig
  /** rotation, radians: 0 puts a spike to the right */ angle?: Sig
  /** only light above this gets spikes (default 2: just the hot points) */ threshold?: Sig
  /** 0 even … 1 tight around the source (default 0.6) */ falloff?: Sig
  color?: Sig<RGB>
}
/** Diffraction spikes on point lights. Put it in the `post` of the layer holding the lights to keep everything else clean. */
export function star(o: StarOpts = {}): PostDef {
  return { kind: 'star', space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const S = await streaker(ctx), n = Math.max(1, Math.round(o.points ?? 4)), even = n % 2 === 0
    return { render(_e, f, src, dst) {
      S.start(src, dst); const length = ev(o.length ?? 320, f), threshold = ev(o.threshold ?? 2, f), s = ev(o.strength ?? 0.6, f) * ev(o.mix ?? 1, f) * (even ? 1 : 0.5), a = ev(o.angle ?? 0, f)
      if (s > 1e-4) for (let i = 0; i < (even ? n / 2 : n); i++) S.ray(src, dst, { angle: a + i * 2 * Math.PI / n, length, threshold, knee: threshold * 0.5, falloff: ev(o.falloff ?? 0.6, f), gain: gainOf(length, s, ev(o.color ?? WHITE, f)), sides: even ? 2 : 1 })
    }, dispose: S.dispose }
  } }
}

// ---- blurs along a path ---------------------------------------------------------------------------------------
// taps^passes effective samples: offsets are the digits of a number, so there is neither banding nor noise.
const MOVES = {
  zoom: 'return o_c.xy+(p-o_c.xy)*exp(-u);',
  spin: 'return o_c.xy+rot(p-o_c.xy,u);',
  dir: 'return p+o_c.zw*u;',
}
const path = (ctx: Ctx, kind: keyof typeof MOVES, taps: number, edge: number) => mk(ctx, `${kind}Blur`, ['c:4', 'u0', 'du', 'k'], ['t'], /* wgsl */ `
  let p=uv01*G.res.xy; var s=vec4f(0.); var w=0.; for(var i=0;i<${taps};i++){ let u=o_u0+f32(i)*o_du; let g=exp(-o_k*f32(i)); s+=_edge(t,mv(p,u),${edge}.)*g; w+=g; } return s/w;`, { fns: `fn mv(p:vec2f,u:f32)->vec2f{ ${MOVES[kind]} }` })

export interface RaysOpts extends Fx {
  /** the light source: `[x,y]` stage units or `[x,y,z]` world point (default frame centre) */ center?: Center
  /** brightness (default 1) */ strength?: Sig
  /** 0..1 how far along the way to the source light is gathered: reach of the shafts (default 0.9; 0.99 = across the whole frame) */ length?: Sig
  /** how fast shafts die out: extra power of the distance (default 0.4) */ decay?: Sig
  /** only light above this casts rays (default 0) */ threshold?: Sig
  color?: Sig<RGB>
}
/** God rays: light bleeds radially away from a source, and whatever is dark in front of it cuts shadows in the shafts. */
export function rays(o: RaysOpts = {}): PostDef {
  return { kind: 'rays', space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx), T = 6, P = 4
    const pre = await mk(ctx, 'rays.in', ['threshold', 'knee'], ['t'], 'let p=uv01*G.res.xy; var s=vec3f(0.); for(var i=0;i<4;i++){ s+=_bright(_at(t,p+(vec2f(f32(i&1),f32(i>>1))*2.-1.)*.5).rgb,o_threshold,o_knee); } return vec4f(s*.25,1.);', { fns: THRESH })
    const go = await path(ctx, 'zoom', T, 1)
    const fin = await mk(ctx, 'rays.mix', ['gain:3'], ['t', 'r'], 'let c=textureLoad(t,vec2i(xy),0); return vec4f(c.rgb+_at(r,xy).rgb*o_gain,c.a);')
    return { render(_e, f, src, dst) {
      const c = at(o.center, f), th = ev(o.threshold ?? 0, f), k = Math.max(0.05, ev(o.decay ?? 0.4, f) - 3 / Math.log(1 - Math.min(0.999, Math.max(0.001, ev(o.length ?? 0.9, f))))), U = Math.min(8, 6 / k), g = ev(o.strength ?? 1, f) * ev(o.mix ?? 1, f) * c[2]
      let a = tg.get('rays.a', ctx.W / 2, ctx.H / 2), b = tg.get('rays.b', ctx.W / 2, ctx.H / 2)
      pre.draw(0, a, { threshold: th, knee: th * 0.5 }, src)
      for (let p = 0; p < P; p++) { const s = 1 / T ** (P - p); go.draw(p, b, { 'c:4': [c[0], c[1], 0, 0], u0: 0, du: U * s, k: k * U * s }, a); [a, b] = [b, a] }
      fin.draw(0, dst, { 'gain:3': (ev(o.color ?? WHITE, f) as number[]).map(x => x * g) }, src, a)
    }, dispose() { for (const p of [pre, go, fin]) p.dispose(); tg.dispose() } }
  } }
}
function pathBlur(kind: keyof typeof MOVES, o: Fx, get: (f: Frame, px: number) => { c: number[]; u: number }): PostDef {
  return { kind: `${kind}Blur`, space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx), T = 8, P = 3, go = await path(ctx, kind, T, 0), fin = await mk(ctx, 'blur.mix', ['mix'], ['t', 'r'], 'return mix(textureLoad(t,vec2i(xy),0),textureLoad(r,vec2i(xy),0),o_mix);')
    return { render(_e, f, src, dst) {
      const v = get(f, ctx.px); let x = src
      for (let p = 0; p < P; p++) { const du = v.u / T ** (P - p), y = tg.get(p % 2 ? 'pb.b' : 'pb.a'); go.draw(p, y, { 'c:4': v.c, u0: -du * (T - 1) / 2, du, k: 0 }, x); x = y }
      fin.draw(0, dst, { mix: ev(o.mix ?? 1, f) }, src, x)
    }, dispose() { go.dispose(); fin.dispose(); tg.dispose() } }
  } }
}
/** Zoom blur: `amount` is the change of scale during the exposure (default 0.15 = 15%). Replaces the image. */
export const zoomBlur = (o: Fx & { center?: Center; amount?: Sig } = {}) => pathBlur('zoom', o, f => ({ c: [...at(o.center, f).slice(0, 2), 0, 0], u: Math.log(1 + Math.max(0, ev(o.amount ?? 0.15, f))) }))
/** Rotational blur around `center`: `angle` radians swept during the exposure (default 0.15). */
export const spinBlur = (o: Fx & { center?: Center; angle?: Sig } = {}) => pathBlur('spin', o, f => ({ c: [...at(o.center, f).slice(0, 2), 0, 0], u: ev(o.angle ?? 0.15, f) }))
/** Directional (motion) blur: `length` design px (default 80) along `angle` radians (default 0, counter-clockwise). */
export const dirBlur = (o: Fx & { angle?: Sig; length?: Sig } = {}) => pathBlur('dir', o, (f, px) => { const a = ev(o.angle ?? 0, f); return { c: [0, 0, Math.cos(a), -Math.sin(a)], u: ev(o.length ?? 80, f) * px } })

/** True gaussian blur of any size. `radius` in design px is the visible reach (2σ, default 24); 0 = sharp. */
export function blur(o: Fx & { radius?: Sig } = {}): PostDef {
  return { kind: 'blur', space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx)
    const half = await mk(ctx, 'blur.down', [], ['t'], 'let e=1./vec2f(textureDimensions(t)); return (textureSampleLevel(t,LIN,uv01-e*.5,0.)+textureSampleLevel(t,LIN,uv01+e*.5,0.)+textureSampleLevel(t,LIN,uv01+e*vec2f(.5,-.5),0.)+textureSampleLevel(t,LIN,uv01+e*vec2f(-.5,.5),0.))*.25;')
    const g: Pass = await mk(ctx, 'blur.gauss', ['d:2', 's'], ['t'], /* wgsl */ `
  let e=o_d/vec2f(textureDimensions(t)); var s=textureSampleLevel(t,LIN,uv01,0.); var w=1.; let n=i32(ceil(o_s*3.)); let k=-.5/(o_s*o_s);
  for(var i=1;i<=n;i+=2){ let a=exp(k*f32(i*i)); let b=exp(k*f32((i+1)*(i+1))); let x=f32(i)+b/(a+b); s+=(a+b)*(textureSampleLevel(t,LIN,uv01+e*x,0.)+textureSampleLevel(t,LIN,uv01-e*x,0.)); w+=2.*(a+b); } return s/w;`)
    const fin = await mk(ctx, 'blur.mix', ['mix'], ['t', 'r'], /* wgsl */ `
  let e=1./vec2f(textureDimensions(r)); var s=vec4f(0.); if(all(textureDimensions(r)==textureDimensions(t))){ s=textureLoad(r,vec2i(xy),0); } else { for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ s+=textureSampleLevel(r,LIN,uv01+e*vec2f(f32(i),f32(j)),0.)*f32((2-abs(i))*(2-abs(j)))/16.; } } }
  return mix(textureLoad(t,vec2i(xy),0),s,o_mix);`)
    return { render(_e, f, src, dst) {
      const sig = Math.max(0, ev(o.radius ?? 24, f)) * ctx.px / 2, m = ev(o.mix ?? 1, f)
      if (sig < 0.2) return fin.draw(0, dst, { mix: 0 }, src, src)
      let l = Math.max(0, Math.min(6, Math.ceil(Math.log2(sig / 6)))), x = src
      while (l > 0 && Math.min(ctx.W, ctx.H) / 2 ** l < 16) l--
      for (let i = 1; i <= l; i++) { const y = tg.get(`b.d${i}`, ctx.W / 2 ** i, ctx.H / 2 ** i); half.draw(i, y, {}, x); x = y }
      // the pyramid itself already blurs: box downsampling + tent upsampling
      const q = 4 ** l, s = Math.max(0.3, Math.sqrt(Math.max(0.09, (sig * sig - (l ? (q - 1) / 3 * 0.5 + q * 0.6 : 0)) / q)))
      const a = tg.get(`b.x${l}`, ctx.W / 2 ** l, ctx.H / 2 ** l), b = tg.get(`b.y${l}`, ctx.W / 2 ** l, ctx.H / 2 ** l)
      g.draw(0, a, { 'd:2': [1, 0], s }, x); g.draw(1, b, { 'd:2': [0, 1], s }, a); fin.draw(0, dst, { mix: m }, src, b)
    }, dispose() { for (const p of [half, g, fin]) p.dispose(); tg.dispose() } }
  } }
}
