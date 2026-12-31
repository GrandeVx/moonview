// Generic lattice simulations: any PDE or cellular automaton, plus ready-made ones.
import type { Ctx } from '../engine.ts'
import type { Frame, LayerBase, LayerDef } from '../types.ts'
import { src } from '../gpu.ts'
import type { Sig } from '../signal.ts'
import { STEP_WGSL, display, hiFmt, lattice, publish, readers, stepU, varsOf, type SimCommon } from './common.ts'

export interface GridOpts extends LayerBase, SimCommon {
  /** cells across the short side (default 512); the lattice covers the whole frame */ size?: number
  /** WGSL for t=0. Scope: uv (stage units, short side -1..1, y up) st (0..1) cell (vec2i) u rnd() P V. Write `s` (vec4f) */ init?: string
  /**
   * WGSL of one update. Scope: s (vec4f, this cell) · N(dx,dy) neighbour · lap (isotropic 9-point laplacian, in cells) · grad() -> array(dx, dy) of vec4f · uv st cell
   * · h (cell size in stage units) u rnd() T dt P V tx_*(). Write `next` (vec4f).
   */
  step: string
  /** updates per simulation step (default 1) */ substeps?: number
  /** edges: true = torus (default), false = mirror, 'zero' = empty outside */ wrap?: boolean | 'zero'
  /** seconds simulated before t=0 (T negative) */ prewarm?: number
  /** WGSL for the picture. Scope: uv xy · s (smoothly interpolated) · at(p)->vec4f · slope(p)->mat2x4f (d/dx, d/dy per stage unit) · h · below(xy) T P V. Write col (vec3f) and a (0 light, 1 opaque). Default `col = vec3f(s.x);` */
  show?: string
  /** anti-aliasing samples of the picture (default 1) */ samples?: number
}

/** Any ping-pong field: write the update rule of one cell. */
export function grid(o: GridOpts): LayerDef { return make(o) }
const make = (o: GridOpts & { showFns?: string }): LayerDef => {
  return { kind: 'grid', blend: 'over', ...o, create: (ctx: Ctx) => createGrid(ctx, o) }
}

/** reading side of a grid picture (shared with physarum) */
export const GRID_SHOW = (ext: number[], h: number, sharp = false) => `const E=vec2f(${ext.map(x => x.toFixed(6)).join(',')}); const h=${h.toFixed(8)};
fn at(p:vec2f)->vec4f{ return ${sharp ? 'sharpTex' : 'smoothTex'}(qt,p/E*.5+.5); }
fn slope(p:vec2f)->mat2x4f{ let x=vec2f(h,0.); let y=vec2f(0.,h); return mat2x4f((at(p+x)-at(p-x))/(2.*h),(at(p+y)-at(p-y))/(2.*h)); }
`

async function createGrid(ctx: Ctx, o: GridOpts & { showFns?: string }) {
  const { gpu } = ctx, label = o.name ?? 'grid', fmt = hiFmt(ctx), dt = ctx.simDt
  const L = lattice(ctx, o.size ?? 512), sub = Math.max(1, Math.round(o.substeps ?? 1)), h = 2 / (o.size ?? 512)
  const tex = [gpu.tex(L.nx, L.ny, fmt, label), gpu.tex(L.nx, L.ny, fmt, label)]
  const U = stepU(ctx), V = varsOf(ctx, o.vars), R = readers(ctx, o.read), seed = ctx.seed * 6151 + 53
  const subU = Array.from({ length: sub }, (_, k) => { const b = gpu.uniform(16); gpu.write(b, new Uint32Array([k, 0, 0, 0])); return b })
  let cur = 0, N = -1
  const warm = Math.round((o.prewarm ?? 0) / dt)
  publish(ctx, o.name, { state: () => tex[cur], ext: L.ext, time: () => (N - warm) * dt })
  const w = o.wrap ?? true
  const wrap = w === true ? 'let q=(c+M)%M; return textureLoad(qt,q,0);' : w === 'zero' ? 'if(any(c<vec2i(0))||any(c>=M)){return vec4f(0.);} return textureLoad(qt,c,0);' : 'let q=M-1-abs(M-1-abs(c)); return textureLoad(qt,q,0);'
  const binds = [{ name: 'U', as: 'uniform:SU' }, { name: '_k', as: 'uniform:vec4u' }, V.bind, { name: 'qt', as: 'utex' }, { name: 'dst', as: `store:${fmt}` }, ...R.binds]
  const program = (kind: string, code: string) => gpu.compute(`${label}.${kind}`, binds, `${STEP_WGSL}${V.code}${R.code}
const M=vec2i(${L.nx},${L.ny}); const h=${h.toFixed(8)}; const dt=${dt / sub}; var<private> cell:vec2i;
fn _at(c:vec2i)->vec4f{ ${wrap} }
fn N(dx:i32,dy:i32)->vec4f{ return _at(cell+vec2i(dx,dy)); }
fn grad()->array<vec4f,2>{ return array<vec4f,2>((N(1,0)-N(-1,0))*.5,(N(0,1)-N(0,-1))*.5); }
${o.fns ? src(`${label}.fns`, o.fns) : ''}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ cell=vec2i(g.xy); if(any(cell>=M)){return;}
  begin(1.); T=U.time-dt*f32(${sub - 1}u-_k.x); loadVars(); _seed(g.x+g.y*8192u,U.step*${sub}u+_k.x,U.seed); let u=rnd();
  let st=(vec2f(g.xy)+.5)/vec2f(M); let uv=(st*2.-1.)*vec2f(${L.ext.map(x => x.toFixed(6)).join(',')});
  ${code} }`)
  const init = await program('init', `var s=vec4f(0.);{${src(`${label}.init`, o.init ?? '')}} textureStore(dst,cell,s);`)
  const step = await program('step', `let s=N(0,0); let lap=(4.*(N(1,0)+N(-1,0)+N(0,1)+N(0,-1))+N(1,1)+N(1,-1)+N(-1,1)+N(-1,-1)-20.*s)/6.; var next=s;{${src(`${label}.step`, o.step)}} textureStore(dst,cell,next);`)
  const show = await display(ctx, label, { samples: o.samples, body: o.show ?? 'col = vec3f(s.x);', binds: [V.bind, { name: 'qt', as: 'tex' }, ...R.binds],
    code: `${V.code}${R.code}${GRID_SHOW(L.ext, h)}${o.showFns ?? ''}${o.fns && !/\bN\(|\bcell\b|\brnd\(/.test(o.fns) ? src(`${label}.fns`, o.fns) : ''}`, load: 'let s=at(uv);' })
  const gx = Math.ceil(L.nx / 8), gy = Math.ceil(L.ny / 8)
  const run = (p: typeof step, k: number) => { p.dispatch(ctx.enc, p.bind(U.buf, subU[k], V.buf, tex[cur], tex[1 - cur], ...R.res()), gx, gy); cur = 1 - cur }
  const go = () => { N++; U.write({ step: N, seed, time: (N - warm) * dt, dt }); for (let k = 0; k < sub; k++) run(step, k) }
  const ensure = (f: Frame) => { if (N >= 0) return; V.write(f); N = 0; cur = 0; U.write({ step: 0, seed, time: -warm * dt, dt }); run(init, sub - 1); ctx.flush(); for (let k = 0; k < warm; k++) { go(); ctx.flush() } }
  return {
    step(_e: GPUCommandEncoder, f: Frame) { ensure(f); V.write(f); go() },
    reset() { N = -1 },
    render(_e: GPUCommandEncoder, f: Frame, target: GPUTexture, below: GPUTexture) { ensure(f); V.write(f); show.draw(ctx.enc, show.bind(below, V.buf, tex[cur], ...R.res()), target) },
    dispose() { for (const t of [...tex, ...subU, U.buf, V.buf]) t.destroy() },
  }
}

/** numbers/signals become vars; strings are WGSL expressions evaluated per cell */
type Expr = Sig | string
const split = (xs: Record<string, Expr>) => { const vars: Record<string, Sig> = {}, e: Record<string, string> = {}; for (const k in xs) { const x = xs[k]; if (typeof x === 'string') e[k] = `(${x})`; else { vars[k] = x; e[k] = `V.${k}` } } return { vars, e } }

export interface PresetOpts extends Omit<GridOpts, 'step'> { step?: string }

/** relief shading of a height field H(p): used by the presets, available in their `show` as relief(p, height) */
const RELIEF = (ch: string) => `
/** lit relief of channel ${ch}: grazing key light, fill, sheen */
fn relief(p:vec2f,height:f32)->f32{ let g=slope(p); let n=normalize(vec3f(-g[0].${ch}*height,-g[1].${ch}*height,1.)); let l=normalize(vec3f(-.55,.7,.42)); let v=vec3f(0.,0.,1.);
  let d=max(dot(n,l),0.); let sp=pow(max(dot(reflect(-l,n),v),0.),24.); let rim=pow(1.-n.z,2.); return .75*d*d+1.1*sp+.35*rim; }
`

/**
 * Gray–Scott reaction–diffusion: s.x food, s.y pattern (0..≈.4), s.z its slow memory.
 * feed/kill: numbers, signals, or WGSL expressions of uv/T/P (`'mix(.02,.06,st.x)'`). Good pairs: coral .0545/.062 · maze .029/.057 · spots .035/.065 (mitosis .0367/.0649) · worms .046/.063 · waves .014/.045 · holes .039/.058.
 */
export function reactionDiffusion(o: PresetOpts & {
  feed?: Expr; kill?: Expr
  /** WGSL → `seed` (f32 0..1) where the pattern starts; scope uv st u. Default: a few random dots */ seed?: string
  /** speed: updates per simulation step (default 24) */ speed?: number
  /** 'relief' lit coral (default) · 'glow' soft light · 'lines' contour filaments */ shade?: 'relief' | 'glow' | 'lines'
  /** brightness */ gain?: Sig
} = {}): LayerDef {
  const { feed = 0.0545, kill = 0.062, seed, speed, shade = 'relief', gain = 1, ...g } = o, { vars, e } = split({ feed, kill })
  const pic = { relief: 'let m=ss(.08,.24,s.y); col=vec3f(V.gain*(m*(.12+1.7*relief(uv,.09))+.1*m*ss(.0,.1,abs(s.y-s.z))));', glow: 'col=vec3f(V.gain*pow(s.y*3.,2.2));', lines: 'let g=slope(uv); let q=length(vec2f(g[0].y,g[1].y)); col=vec3f(V.gain*(.03*s.y+ss(1.6,.0,abs(s.y-.2)/max(q,1e-3)/(1.2/C.e.z))*ss(1.,6.,q)));' }[shade]
  return make({ size: 540, samples: 2, ...g, substeps: g.substeps ?? speed ?? 24, vars: { ...vars, gain, ...g.vars },
    init: g.init ?? `var seed=0.; ${seed ?? 'for(var i=0u;i<14u;i++){ let q=h4(i,91u); seed=max(seed,1.-step(.035,length(uv-(q.xy*2.-1.)*.7))); }'}
s=vec4f(1.-.5*seed,.25*seed*(.8+.4*u.x),0.,0.);`,
    step: g.step ?? `let r=s.x*s.y*s.y; let f=${e.feed}; let k=${e.kill};
next=clamp(s+vec4f(.21*lap.x-r+f*(1.-s.x),.105*lap.y+r-(f+k)*s.y,(s.y-s.z)*.004,0.),vec4f(0.),vec4f(1.));`,
    show: g.show ?? pic, showFns: RELIEF('y') })
}

/**
 * Wave equation: s.x height, s.y velocity. `source` WGSL adds to `push` (acceleration): e.g. `push += 300.*bump(length(uv-P.drop),0.,.02)*sin(TAU*6.*T);`
 * `medium` WGSL may change `c` (speed, stage units/s) and `damp` per cell: lenses, walls (`c = 0.`), slits.
 */
export function waves(o: PresetOpts & { source?: string; medium?: string; /** stage units per second (default 0.8) */ speed?: Sig; /** decay per second (default 0.4) */ damping?: Sig
  /** 'caustic' light focused by the surface (default) · 'height' · 'relief' */ shade?: 'caustic' | 'height' | 'relief'; /** strength of the relief/caustic */ depth?: Sig; gain?: Sig } = {}): LayerDef {
  const { source = '', medium = '', speed = 0.8, damping = 0.4, shade = 'caustic', depth = 1, gain = 1, ...g } = o
  const pic = { caustic: `let q=.35*V.depth; let k=2.*h; let c0=at(uv).x; let xx=(at(uv+vec2f(k,0.)).x+at(uv-vec2f(k,0.)).x-2.*c0)/(k*k); let yy=(at(uv+vec2f(0.,k)).x+at(uv-vec2f(0.,k)).x-2.*c0)/(k*k); let xy_=(at(uv+vec2f(k,k)).x+at(uv-vec2f(k,k)).x-at(uv+vec2f(k,-k)).x-at(uv+vec2f(-k,k)).x)/(4.*k*k);
let j=abs((1.+q*xx*.1)*(1.+q*yy*.1)-q*q*xy_*xy_*.01); let i=1./(j+.09)-.917; col=vec3f(V.gain*.5*max(i,0.));`, height: 'col=vec3f(V.gain*max(s.x,0.));', relief: 'col=vec3f(V.gain*relief(uv,.4*V.depth));' }[shade]
  return make({ size: 720, wrap: false, ...g, substeps: g.substeps ?? 4, vars: { speed, damping, depth, gain, ...g.vars },
    step: g.step ?? `var c=V.speed; var damp=V.damping; var push=0.; ${medium ? `{\n${medium}\n}` : ''} ${source ? `{\n${source}\n}` : ''}
let e=(vec2f(M)*h*.5-abs(uv))/.12; let edge=1.-sat(min(e.x,e.y)); damp+=30.*edge*edge;
let cc=min(c*dt/h,.7); let v=(s.y+cc*cc/dt*lap.x+push*dt)*exp(-damp*dt); next=vec4f(s.x+v*dt,v,0.,0.);`,
    show: g.show ?? pic, showFns: RELIEF('x') })
}

/** Heat equation: s.x diffuses (k, stage units²/s) and cools; `source` WGSL adds to `heat` (per second). Soft glows, frost, memory of what passed. */
export function heat(o: PresetOpts & { source?: string; /** diffusivity (default 0.004) */ k?: Sig; /** cooling per second (default 0.5) */ cooling?: Sig; gain?: Sig } = {}): LayerDef {
  const { source = '', k = 0.004, cooling = 0.5, gain = 1, ...g } = o
  return grid({ size: 270, wrap: false, ...g, substeps: g.substeps ?? 4, vars: { k, cooling, gain, ...g.vars },
    step: g.step ?? `var heat=vec4f(0.); {\n${source}\n} next=(s+min(V.k*dt/(h*h),.22)*lap+heat*dt)*exp(-V.cooling*dt);`, show: g.show ?? 'col=V.gain*vec3f(s.x);' })
}
