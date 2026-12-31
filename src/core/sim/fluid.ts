// 2D incompressible flow: MacCormack advection, vorticity confinement, multigrid pressure projection.
// Velocity lives on a coarse lattice, ink on a fine one, so wisps stay sharp at the output resolution.
import type { Ctx } from '../engine.ts'
import type { Frame, LayerBase, LayerDef } from '../types.ts'
import { src, type BindSpec, type ComputeProgram } from '../gpu.ts'
import { ev, type Sig } from '../signal.ts'
import { STEP_WGSL, display, hiFmt, lattice, publish, readers, stepU, varsOf, type SimCommon } from './common.ts'

export interface FluidOpts extends LayerBase, SimCommon {
  /** velocity cells across the short side (default 384) */ res?: number
  /** ink cells across the short side (default 1080: as sharp as the master) */ ink?: number
  /**
   * WGSL adding ink. Scope: uv (stage units, y up) ink (vec4f, current) vel (vec2f) u rnd() T dt P V tx_*(). Write `add` (vec4f per second):
   * rgb = light, a = heat (what buoyancy lifts); `add = vec4f(d)` does both. Or write `ink` directly.
   */
  emit?: string
  /** WGSL pushing the fluid. Scope: uv vel ink curl (vorticity) u rnd() T dt P V tx_*(). Write `force` (vec2f, acceleration in units/s²), or `vel` directly (jets: `vel = mix(vel, vec2f(0.,2.), mask)`) */
  force?: string
  /** upward acceleration per unit of ink.a (negative sinks). Default 0 */ buoyancy?: Sig
  /** vorticity confinement: puts back the small curls that the grid eats (default 3; 0 off, 15 = crackling) */ vorticity?: Sig
  /** velocity diffusion, units²/s (default 0; honey ≈ 0.01) */ viscosity?: Sig
  /** ink decay per second (default 0.3) */ dissipation?: Sig
  /** velocity decay per second (default 0.05) */ friction?: Sig
  /** multigrid V-cycles per step (default 2) */ iterations?: number
  /** closed box at the frame edges instead of open air */ walls?: boolean
  /** seconds simulated before t=0 (T negative, params at their t=0 value) */ prewarm?: number
  /** WGSL for the picture. Scope: uv xy · ink (vec4f) · vel (vec2f) · curl · inkAt(p)->vec4f velAt(p)->vec2f · below(xy) T P V. Write col (vec3f) and a (0 light, 1 opaque). Default `col = ink.rgb;` */
  show?: string
  /** motion-blur samples of the picture (default 3) */ samples?: number
}

/** Smoke, ink, plumes. Name it and use `particles({ flow: name })` to be carried by it. */
export function fluid(o: FluidOpts = {}): LayerDef {
  return { kind: 'fluid', blend: 'over', ...o, create: (ctx: Ctx) => createFluid(ctx, o) }
}

async function createFluid(ctx: Ctx, o: FluidOpts) {
  const { gpu } = ctx, label = o.name ?? 'fluid', hf = hiFmt(ctx), dt = ctx.simDt
  const L = lattice(ctx, o.res ?? 384, 32), [ex, ey] = L.ext, ds = (o.ink ?? 1080) / (o.res ?? 384)
  const dx = Math.round(L.nx * ds), dy = Math.round(L.ny * ds)
  const V = gpu.tex(L.nx, L.ny, hf, `${label}.vel`), V1 = gpu.tex(L.nx, L.ny, hf), V2 = gpu.tex(L.nx, L.ny, hf)
  const D = [0, 1, 2].map(() => gpu.tex(dx, dy, 'rgba16float', `${label}.ink`))
  let d = 0 // index of the current ink; the other two are scratch
  const U = stepU(ctx), K = gpu.uniform(32, 'fluid'), vars = varsOf(ctx, o.vars), R = readers(ctx, o.read)
  const seed = ctx.seed * 6151 + 29
  let N = -1
  const warm = Math.round((o.prewarm ?? 0) / dt)
  publish(ctx, o.name, { state: () => D[d], vel: () => V, ext: L.ext, time: () => (N - warm) * dt })

  const E = `vec2f(${ex.toFixed(6)},${ey.toFixed(6)})`
  const COMMON = `${STEP_WGSL}${vars.code}const E=${E};
fn st(p:vec2f)->vec2f{ return p/E*.5+.5; }
fn cellPos(c:vec2f,n:vec2u)->vec2f{ return ((c+.5)/vec2f(n)*2.-1.)*E; }
`
  const user = `${R.code}${o.fns ? src(`${label}.fns`, o.fns) : ''}`
  // backtrace with RK2, then semi-Lagrangian; 2nd pass corrects the error by going back forth (MacCormack), limited to the local range
  const ADV = `
fn vAt(p:vec2f)->vec2f{ return textureSampleLevel(vt,LIN,st(p),0.).xy; }
fn trace(p:vec2f,t:f32)->vec2f{ return p+t*vAt(p+.5*t*vAt(p)); }
fn inside(p:vec2f)->f32{ ${o.walls ? 'return 1.;' : `let q=(E-abs(p))*${((o.ink ?? 1080) / 8).toFixed(1)}; return sat(min(q.x,q.y)+1.);`} }
`
  const advB = (fmt: string): BindSpec[] => [{ name: 'U', as: 'uniform:SU' }, { name: 'vt', as: 'tex' }, { name: 'qt', as: 'tex' }, { name: 'dst', as: `store:${fmt}` }]
  const advect = (fmt: string, l: string) => gpu.compute(`${label}.${l}`, advB(fmt), `${COMMON}${ADV}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ let n=textureDimensions(qt); if(any(g.xy>=n)){return;}
  let p=cellPos(vec2f(g.xy),n); let b=trace(p,-U.dt); textureStore(dst,g.xy,textureSampleLevel(qt,LIN,st(b),0.)*inside(b)); }`)
  const MAC = `let n=textureDimensions(qt); if(any(g.xy>=n)){return;} let uv=cellPos(vec2f(g.xy),n);
  begin(1.); T=U.time; loadVars(); _seed(g.x+g.y*8192u,U.step,U.seed); let u=rnd(); let dt=U.dt;
  let bk=trace(uv,-dt); let hat=textureLoad(ht,g.xy,0); let old=textureLoad(qt,g.xy,0); let ret=textureSampleLevel(ht,LIN,st(trace(uv,dt)),0.);
  let c=vec2i(floor(st(bk)*vec2f(n)-.5)); let m=vec2i(n)-1; let q0=textureLoad(qt,clamp(c,vec2i(0),m),0); let q1=textureLoad(qt,clamp(c+vec2i(1,0),vec2i(0),m),0); let q2=textureLoad(qt,clamp(c+vec2i(0,1),vec2i(0),m),0); let q3=textureLoad(qt,clamp(c+vec2i(1,1),vec2i(0),m),0);
  var q=mix(hat,clamp(hat+.5*(old-ret),min(min(q0,q1),min(q2,q3)),max(max(q0,q1),max(q2,q3))),step(.999,inside(bk)));`
  const macB = (fmt: string): BindSpec[] => [{ name: 'U', as: 'uniform:SU' }, { name: 'K', as: 'uniform:array<vec4f,2>' }, vars.bind, { name: 'vt', as: 'tex' }, { name: 'qt', as: 'tex' }, { name: 'ht', as: 'tex' }, { name: 'dt_', as: 'tex' }, { name: 'dst', as: `store:${fmt}` }, ...R.binds]
  const h = 2 / (o.res ?? 384)
  const aV = await advect(hf, 'advect'), aD = await advect('rgba16float', 'advect.ink')
  // K: buoyancy, vorticity, viscosity, friction | dissipation
  const force = await gpu.compute(`${label}.force`, macB(hf), `${COMMON}${ADV}${user}
fn _v(c:vec2i)->vec2f{ return textureLoad(vt,clamp(c,vec2i(0),vec2i(${L.nx - 1},${L.ny - 1})),0).xy; }
fn _w(c:vec2i)->f32{ return (_v(c+vec2i(1,0)).y-_v(c-vec2i(1,0)).y-_v(c+vec2i(0,1)).x+_v(c-vec2i(0,1)).x)*${(0.5 / h).toFixed(4)}; }
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ ${MAC}
  let ci=vec2i(g.xy); let curl=_w(ci); let ink=textureSampleLevel(dt_,LIN,st(uv),0.); var vel=q.xy; var force=vec2f(0.,K[0].x*ink.a);
  let gr=vec2f(abs(_w(ci+vec2i(1,0)))-abs(_w(ci-vec2i(1,0))),abs(_w(ci+vec2i(0,1)))-abs(_w(ci-vec2i(0,1)))); let nn=gr/(length(gr)+1e-3);
  force+=K[0].y*${h.toFixed(6)}*curl*vec2f(nn.y,-nn.x);
  let lap=_v(ci+vec2i(1,0))+_v(ci-vec2i(1,0))+_v(ci+vec2i(0,1))+_v(ci-vec2i(0,1))-4.*_v(ci); vel+=min(K[0].z*dt*${(1 / h / h).toFixed(2)},.24)*lap;
  {${src(`${label}.force`, o.force ?? '')}}
  vel=(vel+force*dt)*exp(-K[0].w*dt); let sp=length(vel); vel*=min(1.,12./max(sp,1e-6));
  textureStore(dst,g.xy,vec4f(vel,curl,0.)); }`)
  const emit = await gpu.compute(`${label}.emit`, macB('rgba16float'), `${COMMON}${ADV}${user}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ ${MAC}
  let vel=vAt(uv); var ink=q; var add=vec4f(0.);
  {${src(`${label}.emit`, o.emit ?? '')}}
  textureStore(dst,g.xy,clamp((ink+add*dt)*exp(-K[1].x*dt),vec4f(0.),vec4f(6e4))); }`)

  // ---- pressure: V-cycles of damped Jacobi. rhs already includes h² ---------------------------------
  // ghost cells: open air = zero pressure exactly at the frame edge (antisymmetric, so that all levels agree on where the edge is); walls = mirrored
  const P0 = `let q=clamp(c,vec2i(0),vec2i(textureDimensions(pt))-1); let v=textureLoad(pt,q,0).x; return ${o.walls ? 'v' : 'select(v,-v,any(c!=q))'};`
  const NB = `fn p_(c:vec2i)->f32{ ${P0} }\nfn nb(c:vec2i)->f32{ return p_(c+vec2i(1,0))+p_(c-vec2i(1,0))+p_(c+vec2i(0,1))+p_(c-vec2i(0,1)); }\n`
  const MAIN = '@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ let c=vec2i(g.xy);'
  const r1 = 'store:r32float', ut = (name: string): BindSpec => ({ name, as: 'utex' }), out = { name: 'dst', as: r1 }
  const div = await gpu.compute(`${label}.div`, [ut('vt'), out], `fn v_(c:vec2i)->vec2f{ let n=vec2i(textureDimensions(vt)); let q=clamp(c,vec2i(0),n-1); let v=textureLoad(vt,q,0).xy; ${o.walls ? 'return select(v,-v,c!=q);' : 'return v;'} }
${MAIN} textureStore(dst,c,vec4f(${(h / 2).toFixed(8)}*(v_(c+vec2i(1,0)).x-v_(c-vec2i(1,0)).x+v_(c+vec2i(0,1)).y-v_(c-vec2i(0,1)).y))); }`)
  const smooth0 = await gpu.compute(`${label}.smooth0`, [ut('rt'), out], `${MAIN} textureStore(dst,c,vec4f(-.2*textureLoad(rt,c,0).x)); }`)
  const smooth = await gpu.compute(`${label}.smooth`, [ut('pt'), ut('rt'), out], `${NB}${MAIN} textureStore(dst,c,vec4f(mix(p_(c),(nb(c)-textureLoad(rt,c,0).x)*.25,.8))); }`)
  const restrict = await gpu.compute(`${label}.restrict`, [ut('pt'), ut('rt'), out], `${NB}fn r_(c:vec2i)->f32{ return textureLoad(rt,c,0).x-(nb(c)-4.*p_(c)); }
${MAIN} let f=c*2; textureStore(dst,c,vec4f(r_(f)+r_(f+vec2i(1,0))+r_(f+vec2i(0,1))+r_(f+vec2i(1,1)))); }`)
  const prolong = await gpu.compute(`${label}.prolong`, [ut('pt'), ut('ft'), out], `${NB}${MAIN} let k=c/2; let s=vec2i(select(-1,1,(c.x&1)==1),select(-1,1,(c.y&1)==1));
  textureStore(dst,c,vec4f(textureLoad(ft,c,0).x+(9.*p_(k)+3.*p_(k+vec2i(s.x,0))+3.*p_(k+vec2i(0,s.y))+p_(k+s))/16.)); }`)
  const project = await gpu.compute(`${label}.project`, [ut('vt'), ut('pt'), { name: 'dst', as: `store:${hf}` }], `${NB}${MAIN} let v=textureLoad(vt,c,0);
  textureStore(dst,c,vec4f(v.xy-${(0.5 / h).toFixed(4)}*vec2f(p_(c+vec2i(1,0))-p_(c-vec2i(1,0)),p_(c+vec2i(0,1))-p_(c-vec2i(0,1))),v.zw)); }`)

  const lv = [] as { w: number; h: number; p: GPUTexture[]; r: GPUTexture; i: number }[]
  for (let w = L.nx, hh = L.ny; ; w /= 2, hh /= 2) { lv.push({ w, h: hh, p: [gpu.tex(w, hh, 'r32float'), gpu.tex(w, hh, 'r32float')], r: gpu.tex(w, hh, 'r32float'), i: 0 }); if (w % 2 || hh % 2 || Math.min(w, hh) <= 6 || lv.length > 6) break }
  type Op = [ComputeProgram, GPUBindGroup, number, number]
  const ops: Op[] = []
  const at = (w: number) => Math.ceil(w / 8)
  const add = (p: ComputeProgram, l: { w: number; h: number }, ...b: GPUTexture[]) => ops.push([p, p.bind(...b), at(l.w), at(l.h)])
  const sm = (l: typeof lv[0], n: number) => { for (let k = 0; k < n; k++) { add(smooth, l, l.p[l.i], l.r, l.p[1 - l.i]); l.i = 1 - l.i } }
  add(div, lv[0], V2, lv[0].r)
  for (let c = 0; c < (o.iterations ?? 2); c++) {
    lv.forEach((l, k) => { if (k) { add(smooth0, l, l.r, l.p[0]); l.i = 0 } sm(l, k === lv.length - 1 ? 24 : 2); if (k < lv.length - 1) add(restrict, lv[k + 1], l.p[l.i], l.r, lv[k + 1].r) })
    for (let k = lv.length - 2; k >= 0; k--) { const l = lv[k], u = lv[k + 1]; add(prolong, l, u.p[u.i], l.p[l.i], l.p[1 - l.i]); l.i = 1 - l.i; sm(l, 2) }
  }
  if (lv[0].i) sm(lv[0], 1) // end where the next step warm-starts
  add(project, lv[0], V2, lv[0].p[0], V)

  const show = await display(ctx, label, { samples: o.samples ?? 3, body: o.show ?? 'col = ink.rgb;',
    binds: [{ name: 'U', as: 'uniform:SU' }, vars.bind, { name: 'vt', as: 'tex' }, { name: 'qt', as: 'tex' }, ...R.binds],
    code: `${COMMON}${user}fn velAt(p:vec2f)->vec2f{ return textureSampleLevel(vt,LIN,st(p),0.).xy; }
fn inkAt(p:vec2f)->vec4f{ return sharpTex(qt,st(p-velAt(p)*(T-U.time))); }`,
    load: 'let vel=velAt(uv); let curl=textureSampleLevel(vt,LIN,st(uv),0.).z; let ink=inkAt(uv);' })

  const kd = new Float32Array(8)
  const fill = (f: Frame) => { const e = (s: Sig | undefined, d: number) => ev(s ?? d, f) as number; kd.set([e(o.buoyancy, 0), e(o.vorticity, 3), e(o.viscosity, 0), e(o.friction, 0.05), e(o.dissipation, 0.3)]); gpu.write(K, kd); vars.write(f) }
  const go = () => {
    N++; U.write({ step: N, seed, time: (N - warm) * dt, dt })
    const e = ctx.enc, vx = at(L.nx), vy = at(L.ny), ix = at(dx), iy = at(dy), r = R.res()
    aV.dispatch(e, aV.bind(U.buf, V, V, V1), vx, vy)
    force.dispatch(e, force.bind(U.buf, K, vars.buf, V, V, V1, D[d], V2, ...r), vx, vy)
    for (const [p, b, x, y] of ops) p.dispatch(e, b, x, y)
    const a = D[(d + 1) % 3], b = D[(d + 2) % 3]
    aD.dispatch(e, aD.bind(U.buf, V, D[d], a), ix, iy)
    emit.dispatch(e, emit.bind(U.buf, K, vars.buf, V, D[d], a, D[d], b, ...r), ix, iy)
    d = (d + 2) % 3
  }
  const clear = (t: GPUTexture) => ctx.enc.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }).end()
  const ensure = (f: Frame) => { if (N >= 0) return; fill(f); N = 0; for (const t of [V, D[d]]) clear(t); clearR32(lv[0].p[0]); U.write({ step: 0, seed, time: -warm * dt, dt }); for (let k = 0; k < warm; k++) { go(); ctx.flush() } }
  const zero = gpu.buffer(Math.ceil(L.nx * 4 / 256) * 256 * L.ny)
  const clearR32 = (t: GPUTexture) => ctx.enc.copyBufferToTexture({ buffer: zero, bytesPerRow: Math.ceil(L.nx * 4 / 256) * 256 }, { texture: t }, [L.nx, L.ny])
  return {
    step(_e: GPUCommandEncoder, f: Frame) { ensure(f); fill(f); go() },
    reset() { N = -1 },
    render(_e: GPUCommandEncoder, f: Frame, target: GPUTexture, below: GPUTexture) { ensure(f); fill(f); show.draw(ctx.enc, show.bind(below, U.buf, vars.buf, V, D[d], ...R.res()), target) },
    dispose() { for (const t of [V, V1, V2, ...D, ...lv.flatMap(l => [...l.p, l.r]), zero, U.buf, K, vars.buf]) t.destroy() },
  }
}
