// Score-based diffusion of point clouds, with the exact score.
// Forward process: x = x0 + σ·ε. The density of x at noise level σ is the target convolved with a gaussian; for an empirical target
// {aⱼ} its score is known in closed form: ∇log p(x,σ) = (D(x,σ) − x)/σ², D = Σ aⱼ wⱼ e^{-|x-aⱼ|²/2σ²} / Σ …  (what a denoiser network learns).
// Integrating the probability-flow ODE dx/dσ = (x − D)/σ from pure noise down to σ=0 carries each particle along the trajectory a trained
// model would give it. Trajectories are computed once on the GPU and stored, so any instant can be read directly: stateless, seekable.
import type { Ctx } from '../engine.ts'
import type { Frame, LayerDef } from '../types.ts'
import { createSplat, type PointsOpts } from '../points.ts'
import { FORM_WGSL, Gen, type DataSink, type Form } from '../form.ts'
import { src } from '../gpu.ts'
import { ev, type Sig } from '../signal.ts'

export interface DiffusionOpts {
  /** WGSL expression for the diffusion time (default 'P.k', a scene param): 0 = noise, 1 = the form; with several forms 1 = first formed, 2 = second formed, …, passing through noise in between */ k?: string
  /** distinct trajectories (default 262144) */ n?: number
  /** points of the target seen by each batch of trajectories (default 2048): fewer = coarser modes, sharper decisions */ anchors?: number
  /** stored keyframes along k (default 28) */ keys?: number
  /** radius (std) of the initial gaussian cloud (default 0.6) */ spread?: number
  /** draw each particle's path over the last `trail` of k (e.g. 0.12): shows the flow field as filaments */ trail?: number
  /** noise left at k=1, world units (default 0.002: about a pixel, hides the grain) */ softness?: number
  /** how far samples sharing a trajectory spread, as a fraction of the noise level (default 0.22: a smooth cloud). 0 = every trajectory stays one crisp dot, or one thin filament with `trail` */ smear?: number
  /** scene time at which the target forms are sampled (they are frozen: animate the result with warp()) */ at?: number
  seed?: number
}

/** noise level along k, from 4× the cloud radius to ~0, lingering where the shape is decided */
const SIGMA = (name: string, spread: number) => `fn ${name}(k:f32)->f32{ let r=mix(${(4 ** 0.25).toFixed(6)},${(0.004 ** 0.25).toFixed(6)},k); return ${spread.toFixed(5)}*r*r*r*r; }`

/** The diffusion of one or more forms, as a Form: feed it to points(), warp(), morph(), or `particles({target})`. */
export function diffusion(to: Form | Form[], o: DiffusionOpts = {}): Form {
  const forms = [to].flat(), n = Math.ceil((o.n ?? 262144) / 256) * 256, K = Math.max(4, o.keys ?? 28), M = Math.ceil((o.anchors ?? 2048) / 64) * 64, spread = o.spread ?? 0.6
  const offs = new WeakMap<DataSink, number[]>()
  return { isForm: true, n: 2e6, emit(g) {
    let off = offs.get(g.dataSink)
    if (!off) { off = forms.map(f => {
      const t = new Gen('diffusion', g.dataSink, g.host), fn = t.form(f) // compiled now, not in solve(): its own data (capsules, text, …) must be in the pool before upload
      return g.dataSink.reserve(n * K, (ctx, data, at) => solve(ctx, data, at, t, fn, f.strands ?? 1))
    }); offs.set(g.dataSink, off) }
    const name = g.id('diffusion')
    g.code += /* wgsl */ `
${SIGMA(`${name}_sigma`, spread)}
fn ${name}_key(f:i32,j:u32,q:f32)->vec4f{ const OFF=array<u32,${forms.length}>(${off.map(x => `${x}u`).join(',')}); let x=clamp(q,0.,1.)*${K - 1}.; let i=min(i32(x),${K - 2}); let t=x-f32(i); let b=OFF[f]+j*${K}u;
  let p1=DATA[b+u32(i)]; let p2=DATA[b+u32(i)+1u]; let p0=DATA[b+u32(max(i-1,0))]; let p3=DATA[b+u32(min(i+2,${K - 1}))];
  let m1=(p2-p0)*select(.5,1.,i==0); let m2=(p3-p1)*select(.5,1.,i==${K - 2}); let t2=t*t; let t3=t2*t; return p1*(2.*t3-3.*t2+1.)+p2*(3.*t2-2.*t3)+m1*(t3-2.*t2+t)+m2*(t3-t2); }
fn ${name}(I:In)->Pt{ let j=I.i%${n}u; var k=0.;${src(`${g.label}.k`, `k = ${o.k ?? 'P.k'};`)}
  ${o.trail ? `let v=h1(I.i^0x51ed27u); k=max(k-${o.trail.toFixed(5)}*v,0.); let w=pow(1.-v,1.5)*2.5;` : 'let w=1.;'}
  k=clamp(k,0.,${forms.length}.); let f=min(i32(floor(k)),${forms.length - 1}); var q=k-f32(f);
  // between two forms: noise the first (its trajectory backwards), then denoise into the second. Both share the same noise, so nothing jumps
  var e=f; if(f>0){ if(q<.5){ e=f-1; q=1.-2.*q; } else { q=2.*q-1.; } } var p=${name}_key(e,j,q);
  // the density is smooth below the noise level: samples sharing a trajectory spread over a fraction of it, so the cloud has no grain
  let sg=${name}_sigma(q); p+=vec4f(gauss3(h4(I.i,0x3c6ef372u))*${(o.smear ?? 0.22).toFixed(4)}*sg/sqrt(1.+sg*sg/${(spread * spread).toFixed(6)})*(1.-ss(.97,1.,q)),0.);
  ${(o.softness ?? 0.002) > 0 ? `p+=vec4f(gauss3(I.u)*${(o.softness ?? 0.002).toFixed(6)},0.);` : ''}
  return Pt(p.xyz,w,vec3f(1.),0.); }
`
    return name
  } }

  async function solve(ctx: Ctx, data: GPUBuffer, at: number, g: Gen, fn: string, s: number) {
    const { gpu } = ctx
    // each batch of 256 trajectories sees its own M samples of the target, so that together they cover it finely
    const B = n / 256, anchors = gpu.buffer(B * M * 16, undefined, 'anchors'), out = gpu.buffer(n * K * 16, undefined, 'trajectories'), U = gpu.uniform(16)
    const total = B * M
    const sample = await gpu.compute('diffusion.anchors', [{ name: 'U', as: 'uniform:vec4u' }, { name: 'dst', as: 'rw:array<vec4f>' }], /* wgsl */ `${FORM_WGSL}${g.code}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) gi:vec3u){ let b=gi.x+(gi.y+U.x)*${256 * 1024}u; if(b>=${total}u){return;} begin(0.); T=${(o.at ?? 0).toFixed(4)};
  // batches take evenly spread, decorrelated indices of one large sampling of the form
  let i=(b/${M}u+(b%${M}u)*${B}u); let per=max(1u,${total}u/${s}u); var I:In; I.i=i; I.n=${total}u; I.f=(f32(i)+.5)/${total}.; I.id=i/per; I.strands=${s}u; I.v=(f32(i%per)+.5)/f32(per);
  I.u=h4(i,U.y); I.h=h4(I.id,U.y^0x2545f491u); I.q=vec2f(f32(i*3242174889u),f32(i*2447445414u))*2.3283064365e-10;
  let p=${fn}(I); dst[b]=vec4f(p.pos,log(max(p.w,1e-9))); }`)
    const flow = await gpu.compute('diffusion.flow', [{ name: 'U', as: 'uniform:vec4u' }, { name: 'anc', as: 'read:array<vec4f>' }, { name: 'dst', as: 'rw:array<vec4f>' }], /* wgsl */ `
${SIGMA('sigma', spread)}
/** the ideal denoiser E[x0|x]: posterior mean over the anchors */
fn D(x:vec3f,s:f32,b:u32)->vec3f{ let c=-.5/(s*s); var best=-1e30; for(var j=0u;j<${M}u;j++){ let a=anc[b+j]; let d=x-a.xyz; best=max(best,c*dot(d,d)+a.w); }
  var m=vec3f(0.); var z=0.; for(var j=0u;j<${M}u;j++){ let a=anc[b+j]; let d=x-a.xyz; let e=exp(c*dot(d,d)+a.w-best); m+=a.xyz*e; z+=e; } return m/z; }
fn view(x:vec3f,s:f32)->vec3f{ return x/sqrt(1.+s*s/${(spread * spread).toFixed(6)}); }
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) gi:vec3u){ let id=gi.x+U.x*256u; if(id>=${n}u){return;} let b=(id/256u)*${M}u;
  var s=sigma(0.); let e=h4(id,U.z); var x=gauss3(e)*s; dst[id*${K}u]=vec4f(view(x,s),1.); const SUB=2;
  for(var k=1u;k<${K}u;k++){ for(var q=0;q<SUB;q++){ let s1=sigma((f32(k)-1.+f32(q+1)/f32(SUB))/${K - 1}.); // Heun's method in σ
      let d=(x-D(x,s,b))/s; let y=x+(s1-s)*d; let d1=(y-D(y,s1,b))/s1; x+=(s1-s)*.5*(d+d1); s=s1; }
    if(k==${K - 1}u){ x=D(x,s,b); dst[id*${K}u+k]=vec4f(x,1.); } else { dst[id*${K}u+k]=vec4f(view(x,s),1.); } } }`)
    const seeds = [(ctx.seed * 7717 + (o.seed ?? 0) * 104729) >>> 0, (ctx.seed * 911 + (o.seed ?? 0) * 6151 + 5) >>> 0]
    ctx.begin()
    const sb = sample.bind(U, anchors)
    for (let y = 0; y < Math.ceil(total / 256 / 1024); y++) { gpu.write(U, new Uint32Array([y, ...seeds, 0])); sample.dispatch(ctx.enc, sb, 1024, 1); ctx.flush() }
    const bg = flow.bind(U, anchors, out), step = 8 // short command buffers: long ones are killed by macOS ("Impacting Interactivity") when the GPU is shared
    for (let i = 0; i < B; i += step) { gpu.write(U, new Uint32Array([i, ...seeds, 0])); flow.dispatch(ctx.enc, bg, Math.min(step, B - i)); ctx.flush(); await gpu.dev.queue.onSubmittedWorkDone() }
    ctx.enc.copyBufferToBuffer(out, 0, data, at * 16, n * K * 16); ctx.submit()
    await gpu.dev.queue.onSubmittedWorkDone()
    for (const b of [anchors, out, U]) b.destroy()
  }
}

export interface DiffuseOpts extends Omit<PointsOpts, 'n' | 'strands' | 'jitter'>, Omit<DiffusionOpts, 'k' | 'n' | 'seed'> {
  /** what the noise becomes: a Form, or several visited in turn */ to: Form | Form[]
  /** signal: 0 = noise … 1 = the form (… 2 = the second form, see diffusion()). Or a WGSL expression such as 'P.k' */ k: Sig | string
  /** distinct trajectories (default 262144) */ n?: number
  /** light samples per frame (default 2e6) */ samples?: number
}
/** Noise condensing into a form along the probability-flow trajectories of a diffusion model with the exact score. */
export function diffuse(o: DiffuseOpts): LayerDef {
  return { kind: 'diffuse', blend: o.solid ? 'over' : 'add', ...o, async create(ctx: Ctx) {
    const { to, k, n, samples, ...rest } = o, expr = typeof k === 'string', u = ctx.gpu.uniform(16, 'diffuse.k')
    const f = diffusion(to, { ...rest, n, k: expr ? (k as string) : 'mix(_dk.x,_dk.y,S)' })
    const s = await createSplat(ctx, f, { ...rest, n: samples }, [{ name: '_dk', as: 'uniform:vec4f', res: u }])
    return { ...s, render(e, fr: Frame, target, below) {
      if (!expr) ctx.gpu.write(u, new Float32Array([ev(k, fr), ev(k, { ...fr, t: fr.t + ctx.shutter, p: (fr.t + ctx.shutter) / fr.dur }), 0, 0]))
      return s.render(e, fr, target, below)
    }, dispose() { s.dispose?.(); u.destroy() } }
  } }
}
