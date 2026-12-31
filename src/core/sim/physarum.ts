// Slime mould: millions of blind agents that smell, turn, walk and leave a trail (Jones 2010).
import type { Ctx } from '../engine.ts'
import type { Frame, LayerBase, LayerDef } from '../types.ts'
import { src } from '../gpu.ts'
import type { Sig } from '../signal.ts'
import { GRID_SHOW } from './grid.ts'
import { STEP_WGSL, display, lattice, publish, readers, stepU, varsOf, type SimCommon } from './common.ts'

export interface PhysarumOpts extends LayerBase, SimCommon {
  /** agents (default 1 500 000) */ n?: number
  /** trail cells across the short side (default 1080) */ size?: number
  /** walking speed, stage units/s (default 0.12) */ speed?: Sig
  /** how far ahead they smell, stage units (default 0.02): sets the mesh size */ reach?: Sig
  /** angle between the sensors, radians (default 0.45). Bigger than `turn` = branching nets, smaller = bands */ spread?: Sig
  /** turn per step, radians (default 0.6) */ turn?: Sig
  /** fraction of trail left after one step (default 0.92): lower = thinner, livelier */ decay?: Sig
  /** WGSL placing the agents. Scope: id n h u rnd() E (half-size of the frame) T P V. Write pos (vec2f, stage units, y up) and a (heading, radians). Default: a disc, heading out */ init?: string
  /** WGSL smelled on top of the trail: scope p (vec2f) T P V tx_*(). Write `food` (f32, trail ≈ 1 on average; negative repels): draws the net into any shape */ food?: string
  /** WGSL run per agent and step after steering. Scope: id h u pos a T dt P V. Write pos, a, `go` (speed multiplier) or `drop` (deposit multiplier) */ step?: string
  /** seconds simulated before t=0 */ prewarm?: number
  /** WGSL for the picture. Scope: uv xy · s (x trail, y its slow average: 1 = mean density) · at(p) slope(p) h below(xy) T P V. Write col, a */ show?: string
  gain?: Sig
  samples?: number
}

/** Living transport networks. */
export function physarum(o: PhysarumOpts = {}): LayerDef {
  return { kind: 'physarum', blend: 'over', ...o, async create(ctx: Ctx) {
    const { gpu } = ctx, label = o.name ?? 'physarum', dt = ctx.simDt, size = o.size ?? 1080, L = lattice(ctx, size), h = 2 / size
    const n = Math.max(256, Math.round(o.n ?? 1_500_000)), E = `vec2f(${L.ext.map(x => x.toFixed(6)).join(',')})`
    const A = gpu.buffer(n * 16, undefined, `${label}.agents`), Q = gpu.buffer(L.nx * L.ny * 4, undefined, `${label}.deposit`)
    const tex = [0, 1].map(() => gpu.tex(L.nx, L.ny, 'rgba16float', label))
    const U = stepU(ctx), V = varsOf(ctx, { speed: o.speed ?? 0.12, reach: o.reach ?? 0.02, spread: o.spread ?? 0.45, turn: o.turn ?? 0.6, decay: o.decay ?? 0.92, gain: o.gain ?? 1, ...o.vars }), R = readers(ctx, o.read)
    const seed = ctx.seed * 6151 + 83, warm = Math.round((o.prewarm ?? 0) / dt)
    let cur = 0, N = -1
    publish(ctx, o.name, { state: () => tex[cur], ext: L.ext, time: () => (N - warm) * dt })
    const groups = Math.ceil(n / 256), gx = Math.min(65535, groups), gy = Math.ceil(groups / gx)
    const walk = await gpu.compute(label, [{ name: 'U', as: 'uniform:SU' }, V.bind, { name: '_A', as: 'rw:array<vec4f>' }, { name: '_Q', as: 'rw:array<atomic<u32>>' }, { name: 'qt', as: 'tex' }, ...R.binds], /* wgsl */ `${STEP_WGSL}${V.code}${R.code}
const E=${E}; const n=${n}u; const dt=${dt};
${o.fns ? src(`${label}.fns`, o.fns) : ''}
fn _smell(p:vec2f)->f32{ var food=0.; {${src(`${label}.food`, o.food ?? '')}} return textureSampleLevel(qt,REP,p/E*.5+.5,0.).x+food; }
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g:vec3u){ let id=g.x+g.y*${gx * 256}u; if(id>=n){return;}
  begin(select(1.,0.,U.start==1u)); T=U.time; loadVars(); _seed(id,U.step,U.seed); let h=h4(id,U.seed); let u=rnd();
  var pos:vec2f; var a:f32; var go=1.; var drop=1.;
  if(U.start==1u){ let d=inDisc(u.xy); pos=d*.55; a=atan2(d.y,d.x)+(u.z-.5); {${src(`${label}.init`, o.init ?? '')}} }
  else { let s=_A[id]; pos=s.xy; a=s.z;
    let f=_smell(pos+V.reach*cs(a)); let l=_smell(pos+V.reach*cs(a+V.spread)); let r=_smell(pos+V.reach*cs(a-V.spread));
    let k=V.turn*(.5+u.x);
    if(f<l&&f<r){ a+=select(-k,k,u.y>.5); } else if(l>r&&l>f){ a+=k; } else if(r>l&&r>f){ a-=k; }
    a+=(u.z-.5)*.12; {${src(`${label}.step`, o.step ?? '')}}
    pos+=V.speed*go*(.7+.6*h.x)*dt*cs(a); pos-=2.*E*floor((pos+E)/(2.*E)); }
  _A[id]=vec4f(pos,a,0.);
  let c=(pos/E*.5+.5)*vec2f(${L.nx}.,${L.ny}.); let i=min(vec2u(c),vec2u(${L.nx - 1}u,${L.ny - 1}u)); atomicAdd(&_Q[i.y*${L.nx}u+i.x],u32(drop*64.+u.w)); }`)
    const spreadP = await gpu.compute(`${label}.diffuse`, [V.bind, { name: '_Q', as: 'rw:array<atomic<u32>>' }, { name: 'qt', as: 'tex' }, { name: 'dst', as: 'store:rgba16float' }], `${V.code}
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u){ if(g.x>=${L.nx}u||g.y>=${L.ny}u){return;} begin(1.); loadVars(); let k=g.y*${L.nx}u+g.x; let q=f32(atomicLoad(&_Q[k]))/64.; atomicStore(&_Q[k],0u);
  let N=vec2f(${L.nx}.,${L.ny}.); let c=(vec2f(g.xy)+.5)/N; let o=.62/N; let old=textureLoad(qt,g.xy,0);
  let b=.25*(textureSampleLevel(qt,REP,c+o,0.)+textureSampleLevel(qt,REP,c-o,0.)+textureSampleLevel(qt,REP,c+vec2f(o.x,-o.y),0.)+textureSampleLevel(qt,REP,c+vec2f(-o.x,o.y),0.));
  let x=mix(old.x,b.x,.7)*V.decay+q*(1.-V.decay)*${(L.nx * L.ny / n).toFixed(6)}; textureStore(dst,g.xy,vec4f(x,mix(b.y,x,.02),0.,0.)); }`)
    const show = await display(ctx, label, { samples: o.samples, body: o.show ?? 'col = vec3f(V.gain*(.07*pow(s.x,1.15)+.05*s.y));', binds: [V.bind, { name: 'qt', as: 'tex' }, ...R.binds], code: `${V.code}${R.code}${GRID_SHOW(L.ext, h, true)}${o.fns ? src(`${label}.fns`, o.fns) : ''}`, load: 'let s=at(uv);' })
    const go = (start = false) => {
      N++; U.write({ step: N, seed, start, time: (N - warm) * dt, dt })
      walk.dispatch(ctx.enc, walk.bind(U.buf, V.buf, A, Q, tex[cur], ...R.res()), gx, gy)
      spreadP.dispatch(ctx.enc, spreadP.bind(V.buf, Q, tex[cur], tex[1 - cur]), Math.ceil(L.nx / 8), Math.ceil(L.ny / 8)); cur = 1 - cur
    }
    const ensure = (f: Frame) => { if (N >= 0) return; V.write(f); ctx.enc.clearBuffer(Q); for (const t of tex) ctx.enc.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 0], storeOp: 'store' }] }).end(); for (let k = 0; k <= warm; k++) { go(k === 0); ctx.flush() } }
    return {
      step(_e, f) { ensure(f); V.write(f); go() },
      reset() { N = -1; cur = 0 },
      render(_e, f, target, below) { ensure(f); V.write(f); show.draw(ctx.enc, show.bind(below, V.buf, tex[cur], ...R.res()), target) },
      dispose() { for (const x of [A, Q, ...tex, U.buf, V.buf]) x.destroy() },
    }
  } }
}
