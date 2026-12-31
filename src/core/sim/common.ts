// Shared plumbing of the simulations: per-step uniforms, `vars`, reading other simulations, the display pass.
import type { Ctx } from '../engine.ts'
import type { Frame } from '../types.ts'
import type { BindSpec } from '../gpu.ts'
import { MoonError, src } from '../gpu.ts'
import { ev, type Sig } from '../signal.ts'

export interface SimCommon {
  /** helper WGSL functions, visible to every body of this layer */ fns?: string
  /** extra numeric signals, read in every body as `V.name` (f32). Scene `params` are already there as `P.name` */ vars?: Record<string, Sig>
  /** names of earlier fluid/grid/physarum layers: gives `tx_<name>(p: vec2f) -> vec4f` (their state at stage position p) */ read?: string[]
}

/** what a simulation publishes to the ones after it */
export interface SimField { state(): GPUTexture; vel?(): GPUTexture; ext: [number, number]; time(): number }
const fields = new WeakMap<Ctx, Map<string, SimField>>()
export const publish = (ctx: Ctx, name: string | undefined, f: SimField) => { if (!name) return; let m = fields.get(ctx); if (!m) fields.set(ctx, (m = new Map())); m.set(name, f) }

const v2 = (e: number[]) => `vec2f(${e.map(x => x.toFixed(6)).join(',')})`

/** Bindings + WGSL to sample earlier simulations. `flow` adds flow(pos)->vec3f. */
export function readers(ctx: Ctx, names: string[] = [], flow?: string) {
  const get = (n: string) => { const f = fields.get(ctx)?.get(n); if (!f) throw new MoonError(`"${n}" is not an earlier fluid/grid/physarum layer (simulations must be named and listed before their readers)`); return f }
  const all = names.map(n => ({ n, f: get(n) })), fl = flow ? get(flow) : null
  if (fl && !fl.vel) throw new MoonError(`flow: "${flow}" is not a fluid`)
  const binds: BindSpec[] = [...all.map(({ n }) => ({ name: `_s_${n}`, as: 'tex' })), ...(fl ? [{ name: '_flow', as: 'tex' }] : [])]
  const at = (t: string, e: number[]) => `textureSampleLevel(${t},LIN,p.xy/${v2(e)}*.5+.5,0.)`
  const code = all.map(({ n, f }) => `fn tx_${n}(p:vec2f)->vec4f{ return ${at(`_s_${n}`, f.ext)}; }\n`).join('') + (fl ? `fn flow(p:vec3f)->vec3f{ let q=abs(p.xy)/${v2(fl.ext)}; if(max(q.x,q.y)>1.){return vec3f(0.);} return vec3f(${at('_flow', fl.ext)}.xy,0.); }\n` : '')
  return { binds, code, res: () => [...all.map(x => x.f.state()), ...(fl ? [fl.vel!()] : [])] }
}

/** `vars` → private struct V, filled by loadVars() */
export function varsOf(ctx: Ctx, vars: Record<string, Sig> = {}) {
  const ks = Object.keys(vars), size = Math.max(1, Math.ceil(ks.length / 4)), buf = ctx.gpu.uniform(size * 16, 'vars'), d = new Float32Array(size * 4)
  return {
    bind: { name: '_vb', as: `uniform:array<vec4f,${size}>` } as BindSpec, buf,
    code: `struct Vars{ ${ks.map(k => `${k}:f32,`).join(' ') || '_none:f32,'} }; var<private> V:Vars;\nfn loadVars(){ ${ks.map((k, i) => `V.${k}=_vb[${i >> 2}][${i & 3}];`).join(' ')} }\n`,
    write(f: Frame) { ks.forEach((k, i) => (d[i] = Number(ev(vars[k], f)))); ctx.gpu.write(buf, d) },
  }
}

/** per-step uniform: T is the time of the state being written */
export const STEP_WGSL = /* wgsl */ `
struct SU { step:u32, seed:u32, slot:u32, start:u32, time:f32, dt:f32, a:f32, b:f32 };
var<private> _rid:u32; var<private> _rk:u32;
/** four fresh random numbers at every call */
fn rnd()->vec4f{ _rk+=1u; return h4(_rid,_rk); }
fn _seed(id:u32,step:u32,salt:u32){ _rid=id; _rk=pcg(step^pcg(salt)); }
`
export function stepU(ctx: Ctx) {
  const buf = ctx.gpu.uniform(32, 'step'), a = new ArrayBuffer(32), u = new Uint32Array(a), f = new Float32Array(a)
  return { buf, write(o: { step: number; seed: number; slot?: number; start?: boolean; time: number; dt: number; a?: number; b?: number }) { u[0] = o.step; u[1] = o.seed >>> 0; u[2] = o.slot ?? 0; u[3] = o.start ? 1 : 0; f[4] = o.time; f[5] = o.dt; f[6] = o.a ?? 0; f[7] = o.b ?? 0; ctx.gpu.write(buf, a) } }
}

/** float textures need `float32-filterable` to be sampled */
export const hiFmt = (ctx: Ctx): 'rgba32float' | 'rgba16float' => (ctx.gpu.dev.features.has('float32-filterable') ? 'rgba32float' : 'rgba16float')

/** a lattice covering the whole frame in stage units (short side -1..1, y up), `res` cells across the short side */
export function lattice(ctx: Ctx, res: number, multiple = 1) {
  const s = Math.min(ctx.W, ctx.H), up = (x: number) => Math.ceil(x / multiple - 1e-6) * multiple
  const nx = up(Math.round(res * ctx.W / s)), ny = up(Math.round(res * ctx.H / s))
  return { nx, ny, ext: [nx / res, ny / res] as [number, number] }
}

export const BICUBIC = /* wgsl */ `
/** C2-smooth reconstruction (B-spline) */
fn smoothTex(t:texture_2d<f32>,st:vec2f)->vec4f{ let N=vec2f(textureDimensions(t)); let x=st*N-.5; let i=floor(x); let f=x-i; let g=1.-f;
  let w0=g*g*g/6.; let w1=2./3.-.5*f*f*(2.-f); let w3=f*f*f/6.; let w2=1.-w0-w1-w3; let a=w0+w1; let b=w2+w3;
  let p=(i-.5+w1/a)/N; let q=(i+1.5+w3/b)/N;
  return (textureSampleLevel(t,LIN,p,0.)*a.x+textureSampleLevel(t,LIN,vec2f(q.x,p.y),0.)*b.x)*a.y+(textureSampleLevel(t,LIN,vec2f(p.x,q.y),0.)*a.x+textureSampleLevel(t,LIN,q,0.)*b.x)*b.y; }
/** sharp reconstruction (Catmull-Rom, 9 taps) */
fn sharpTex(t:texture_2d<f32>,st:vec2f)->vec4f{ let N=vec2f(textureDimensions(t)); let x=st*N-.5; let i=floor(x); let f=x-i;
  let w0=f*(-.5+f*(1.-.5*f)); let w1=1.+f*f*(-2.5+1.5*f); let w3=f*f*(-.5+.5*f); let w2=1.-w0-w1-w3; let m=w1+w2;
  let p=array<vec2f,3>((i-.5)/N,(i+.5+w2/m)/N,(i+2.5)/N); let w=array<vec2f,3>(w0,m,w3); var s=vec4f(0.);
  for(var a=0;a<3;a++){ for(var b=0;b<3;b++){ s+=textureSampleLevel(t,LIN,vec2f(p[a].x,p[b].y),0.)*w[a].x*w[b].y; } } return max(s,vec4f(0.)); }
`

/** Fullscreen display pass shared by grid-like simulations. `load` defines the scope of `body`. */
export async function display(ctx: Ctx, label: string, o: { binds: BindSpec[]; code: string; load: string; body: string; samples?: number }) {
  const n = Math.max(1, Math.round(o.samples ?? 1))
  return ctx.gpu.raster(`${label}.show`, [{ name: '_below', as: 'tex' }, ...o.binds], `${BICUBIC}
fn below(xy:vec2f)->vec3f{ return textureSampleLevel(_below,LIN,xy/G.res.xy,0.).rgb; }
${o.code}
fn _shade(xy:vec2f)->vec4f{ let uv=stageUV(xy); var col=vec3f(0.); var a=0.;
${o.load}{${src(`${label}.show`, o.body)}}
return vec4f(col,a); }
fn fs(pxy:vec2f,_uv:vec2f)->vec4f{ var s=vec4f(0.);
  for(var k=0u;k<${n}u;k++){ begin((f32(k)+.5)/${n}.); loadVars(); let j=${n > 1 ? 'fract(vec2f(.5,.5)+f32(k)*vec2f(.7548776662,.5698402910))-.5' : 'vec2f(0.)'}; s+=_shade(pxy+j); }
  return clamp(s/${n}.,vec4f(0.),vec4f(6e4)); }`)
}
