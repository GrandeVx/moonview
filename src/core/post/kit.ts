// Shared machinery of the post effects: auto-packed option uniforms, sampling helpers, single and multi-pass plumbing.
import type { Ctx } from '../engine.ts'
import type { Frame, PostDef, PostRT, RGB } from '../types.ts'
import { ev, type Sig } from '../signal.ts'

export type Space = 'hdr' | 'display' | 'final'
/** Options every effect accepts. */
export interface Fx {
  /** 0 = untouched image … 1 = full effect. Animate it to bring any effect in and out (default 1) */ mix?: Sig
  /** where in the pipeline it runs: 'hdr' scene light before the look · 'display' after the look, below the HUD · 'final' above the HUD */ space?: Space
}
/** `[x, y]` = stage units (short side -1..1, y up) or `[x, y, z]` = a world point, projected by the camera */
export type Center = Sig<number[]>
/** what happens when an effect looks outside of the frame */
export type Edge = 'mirror' | 'black' | 'clamp'
export const EDGE = { clamp: 0, black: 1, mirror: 2 }

/** centre → [x px, y px, visible 0|1] */
export function at(c: Center | undefined, f: Frame): [number, number, number] {
  const v = ev(c ?? [0, 0], f) as number[]
  if (v.length > 2) { const p = f.project(v); return [p[0], p[1], p[2] > 1e-3 ? 1 : 0] }
  return [f.cam.cx + v[0] * f.cam.pxScale, f.cam.cy - v[1] * f.cam.pxScale, 1]
}

export const LIB = /* wgsl */ `
fn _lum(c:vec3f)->f32{ return dot(c,vec3f(.2126,.7152,.0722)); }
fn _at(tx:texture_2d<f32>,xy:vec2f)->vec4f{ return textureSampleLevel(tx,LIN,xy/G.res.xy,0.); }
/** 0 clamp · 1 black (one-pixel soft border) · 2 mirror */
fn _edge(tx:texture_2d<f32>,xy:vec2f,m:f32)->vec4f{
  if(m>1.5){ let q=abs(fract(xy/G.res.xy*.5+.5)*2.-1.); return textureSampleLevel(tx,LIN,q,0.); }
  let k=clamp(min(xy,G.res.xy-xy)+.5,vec2f(0.),vec2f(1.)); return _at(tx,xy)*select(1.,k.x*k.y,m>.5); }
/** Catmull-Rom, clamped to the neighbourhood: resampling that neither blurs nor rings */
fn _cubic(tx:texture_2d<f32>,xy:vec2f)->vec4f{
  let b=floor(xy-.5)+.5; let f=xy-b; let w0=f*(-.5+f*(1.-.5*f)); let w1=1.+f*f*(-2.5+1.5*f); let w2=f*(.5+f*(2.-1.5*f)); let w3=f*f*(-.5+.5*f);
  let w12=w1+w2; let o=w2/w12; let p0=b-1.; let p3=b+2.; let p=b+o;
  let s=_at(tx,vec2f(p.x,p0.y))*w12.x*w0.y+_at(tx,vec2f(p0.x,p.y))*w0.x*w12.y+_at(tx,p)*w12.x*w12.y+_at(tx,vec2f(p3.x,p.y))*w3.x*w12.y+_at(tx,vec2f(p.x,p3.y))*w12.x*w3.y;
  let n=w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y;
  let i=vec2i(b); let e=vec2i(G.res.xy)-1; let A=textureLoad(tx,clamp(i,vec2i(0),e),0); let B=textureLoad(tx,clamp(i+vec2i(1,0),vec2i(0),e),0); let D=textureLoad(tx,clamp(i+vec2i(0,1),vec2i(0),e),0); let E=textureLoad(tx,clamp(i+vec2i(1,1),vec2i(0),e),0);
  return clamp(s/n,min(min(A,B),min(D,E)),max(max(A,B),max(D,E))); }
fn _uv2xy(uv:vec2f)->vec2f{ return uv*vec2f(1.,-1.)*C.e.z+C.e.xy; }
`
/** option values: key 'name' (f32) or 'name:n' (vecNf) → visible in WGSL as o_name */
export type Vals = Record<string, number | number[]>

export interface Pass { /** k: distinct index for every draw of this pass within one frame */ draw(k: number, dst: GPUTexture | GPUTextureView, v: Vals, ...tx: GPUTexture[]): void; dispose(): void }
/** compile a fullscreen pass. `body` returns vec4f; in scope xy, uv01 (0..1, y down), px (device px per design px), o_* options, textures by name */
export async function mk(ctx: Ctx, label: string, opts: string[], texs: string[], body: string, o: { fns?: string; binds?: { name: string; as: string }[]; blend?: GPUBlendState; clear?: boolean } = {}): Promise<Pass> {
  const N = Math.max(1, opts.length), sw = ['.x', '.xy', '.xyz', ''], ty = ['f32', 'vec2f', 'vec3f', 'vec4f']
  const os = opts.map(x => { const [n, k] = x.split(':'); return { key: x, n, k: Number(k ?? 1) } })
  const prog = await ctx.gpu.raster(label, [{ name: '_O', as: `uniform:array<vec4f,${N}>` }, ...texs.map(name => ({ name, as: 'tex' })), ...(o.binds ?? [])], `${LIB}
${os.map(x => `var<private> o_${x.n}:${ty[x.k - 1]};`).join('')} var<private> px:f32;
${o.fns ?? ''}
fn fs(xy:vec2f,uv01:vec2f)->vec4f{ begin(.5); px=G.res.z; ${os.map((x, i) => `o_${x.n}=_O[${i}]${sw[x.k - 1]};`).join('')}
${body}
}`, 'rgba16float', o.blend)
  const bufs: GPUBuffer[] = [], data = new Float32Array(N * 4)
  return {
    draw(k, dst, v, ...tx) {
      const b = (bufs[k] ??= ctx.gpu.uniform(N * 16, label)); data.fill(0)
      os.forEach((x, i) => { const y = v[x.key]; if (Array.isArray(y)) for (let j = 0; j < x.k; j++) data[i * 4 + j] = y[j] ?? 0; else data[i * 4] = Number(y) })
      ctx.gpu.write(b, data); prog.draw(ctx.enc, prog.bind(b, ...tx), dst, o.clear ?? true)
    },
    dispose() { bufs.forEach(b => b.destroy()) },
  }
}
/** one-pass effect. The body reads `src0` (source pixel) and rewrites `c` (vec4f, starts as src0) */
export function pass(kind: string, space: Space, o: Fx, opts: Record<string, Sig<any> | ((f: Frame) => any)>, body: string, x: { fns?: string; inputs?: string[] } = {}): PostDef {
  const keys = [...Object.keys(opts), 'mix'], names = x.inputs ?? []
  return { kind, space: o.space ?? space, async create(ctx: Ctx): Promise<PostRT> {
    const p = await mk(ctx, kind, keys, ['_src', ...names.map(n => `_t_${n}`)], `let src0=textureLoad(_src,vec2i(xy),0); var c=src0;\n${body}\nreturn mix(src0,c,o_mix);`, { fns: `${INPUTS(names)}${x.fns ?? ''}` })
    return { render(_e, f, s, d) { const v: Vals = { mix: ev(o.mix ?? 1, f) }; for (const k in opts) v[k] = ev(opts[k], f); p.draw(0, d, v, s, ...names.map(n => ctx.layerTex(n))) }, dispose: p.dispose }
  } }
}
/** a layer holds light; effects made for the finished picture see it as it will look, and what they give back becomes light again */
const LOOK = (dir: 'seen' | 'light'): PostDef => ({ kind: dir, space: 'hdr', async create(ctx) {
  const p = await mk(ctx, dir, ['k:3'], ['_src'], dir === 'seen' ? 'let c=textureLoad(_src,vec2i(xy),0); let x=max(c.rgb,vec3f(0.))*o_k.x; var y=x; if(o_k.z<.5){y=1.-exp(-x);}else if(o_k.z<1.5){y=log2(1.+x*255.)/8.;} return vec4f(pow(clamp(y,vec3f(0.),vec3f(1.)),vec3f(o_k.y)),c.a);'
    : 'let c=textureLoad(_src,vec2i(xy),0); let y=pow(clamp(c.rgb,vec3f(0.),vec3f(.997)),vec3f(1./o_k.y)); var x=y; if(o_k.z<.5){x=-log(1.-y);}else if(o_k.z<1.5){x=(exp2(y*8.)-1.)/255.;} return vec4f(x/max(o_k.x,1e-4),c.a);')
  return { render(_e, f, s, d) { const l = ctx.look(f); p.draw(0, d, { 'k:3': [l.exposure, l.gamma, l.curve] }, s) }, dispose: p.dispose }
} })
export const onLayer = (l: PostDef[]): PostDef[] => l.flatMap((d, i) => [...(d.space !== 'hdr' && (l[i - 1]?.space ?? 'hdr') === 'hdr' ? [LOOK('seen')] : []), d, ...(d.space !== 'hdr' && (l[i + 1]?.space ?? 'hdr') === 'hdr' ? [LOOK('light')] : [])])
export const INPUTS = (names: string[]) => `
/** the image at any pixel position */
fn img(xy:vec2f)->vec4f{ return _at(_src,xy); }
${names.map(n => `fn tx_${n}(xy:vec2f)->vec4f{ return _at(_t_${n},xy); }`).join('\n')}
`
export const ADD: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } }
export const WHITE: RGB = [1, 1, 1]
/** simple grow-only pool of render targets owned by one effect */
export class Targets {
  m = new Map<string, GPUTexture>(); ctx: Ctx
  constructor(ctx: Ctx) { this.ctx = ctx }
  get(name: string, w = this.ctx.W, h = this.ctx.H) {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h)); const t = this.m.get(name)
    if (t && t.width === w && t.height === h) return t
    // the old one may still be referenced by commands being recorded: let the garbage collector take it
    const n = this.ctx.gpu.tex(w, h, 'rgba16float', name); this.m.set(name, n); return n
  }
  dispose() { this.m.forEach(t => t.destroy()) }
}
