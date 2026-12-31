// Stateful particles. State and a ring buffer of past positions live on the GPU; the light accumulator draws them as
// continuous curves *in time*: every light sample picks an instant inside the shutter (and along the trail) and the
// position there is interpolated through the history. Motion blur, streaks and trails are the same thing.
import type { Ctx } from '../engine.ts'
import type { Frame, LayerDef } from '../types.ts'
import { createSplat, type PointsOpts } from '../points.ts'
import { FORM_WGSL, Gen, form, type Form } from '../form.ts'
import { src, type BindSpec } from '../gpu.ts'
import { FORCES } from './forces.ts'
import { STEP_WGSL, readers, stepU, varsOf, type SimCommon } from './common.ts'

export interface ParticleInit { isInit: true; form: Form; body: string }
/** Births on a form: `init: initFrom(torus(), 'vel = curl(pos)*.2; life = 1.+u.x;')`. The body runs after `pos` (and `w`) are set. */
export const initFrom = (form: Form, body = ''): ParticleInit => ({ isInit: true, form, body })

export interface TrailOpts {
  /** stored points per trail (default 48) */ len?: number
  /** simulation steps between points (default 1). Duration = len·every/simRate seconds */ every?: number
  /** brightness along the trail = (1-v)^taper (default 1.5; 0 = constant) */ taper?: number
}
export interface ParticlesOpts extends Omit<PointsOpts, 'n' | 'strands' | 'jitter'>, SimCommon {
  /** number of particles (default 50 000) */ n?: number
  /**
   * WGSL run at every birth. Scope: id n h (4 constants per particle) u (4 fresh randoms) rnd() (4 more at each call) · T (exact birth time) dt P V · goal
   * · births (how many times it was born before). Write: pos vel w (light, default 1) life (seconds to live, default forever) aux (vec4f, yours).
   * Or a Form / `initFrom(form, body)` to be born on a shape.
   */
  init?: string | Form | ParticleInit
  /**
   * WGSL run at every step. Same scope, plus `age` and `k` (age/lifetime, 0..1). Add forces to `acc`; or write vel, pos, w, life, aux directly.
   * After the body the engine does: vel += acc·dt, pos += vel·dt, life -= dt (so do NOT integrate yourself; to place particles by hand write pos and keep vel zero).
   * T is the time of the state being computed. `life = 0.` → reborn now; `life = -2.` → dark for 2 s, then reborn. `cut = true` → jumped: don't draw a line here.
   */
  step?: string
  /** WGSL run per light sample. Scope: pos vel w v (0 head … 1 tail) id h u (random per sample) life age k aux T P V. Write pos w col size. `w` already includes the taper */
  draw?: string
  /** trail behind each particle: seconds, or {len, every, taper}. false = only the motion-blur streak */
  trail?: number | TrailOpts | false
  /** light samples per particle (default: total ≈ 4M, at least one per trail point) */ samples?: number
  /** particles are not all born at t=0 but over this many seconds */ stagger?: number
  /** seconds simulated before t=0 (T is negative there; params hold their t=0 value), so that emitters are already flowing */ prewarm?: number
  /** a Form (or several) evaluated for each particle: gives `goal: vec3f` (and `goals[k]: vec4f`, w = its light) to be attracted to */
  target?: Form | Form[]
  /** name of an earlier fluid(): gives `flow(pos) -> vec3f`, its velocity in world units/s on the plane z=0 */ flow?: string
  /** constant data for the bodies: read DATA[D0+i] (vec4f), DN = count */ data?: Float32Array
}

const STATE = /* wgsl */ `
struct PState { pos:vec3f, life:f32, vel:vec3f, w:f32, aux:vec4f, age:f32, births:f32, cutSlot:f32, cutStep:f32 };
`

/** Stateful particles drawn as light, streaks or long silky trails. */
export function particles(o: ParticlesOpts): LayerDef {
  return { kind: 'particles', blend: o.solid ? 'over' : 'add', ...o, create: (ctx: Ctx) => createParticles(ctx, o) }
}

async function createParticles(ctx: Ctx, o: ParticlesOpts) {
  const { gpu } = ctx, label = o.name ?? 'particles', n = Math.max(1, Math.round(o.n ?? 50_000)), dt = ctx.simDt
  const tr: Required<TrailOpts> | null = o.trail ? (typeof o.trail === 'number'
    ? (() => { const s = Math.max(1, (o.trail as number) / dt), every = Math.max(1, Math.round(s / 64)); return { len: Math.ceil(s / every), every, taper: 1.5 } })()
    : { len: 48, every: 1, taper: 1.5, ...o.trail }) : null
  const every = tr?.every ?? 1, len = tr?.len ?? 0
  const ring = len + Math.ceil(Math.max(ctx.shutter / dt, 1) / every) + 4
  const S = gpu.buffer(n * 64, undefined, `${label}.state`), H = gpu.buffer(n * ring * 16, undefined, `${label}.history`)
  const U = stepU(ctx), V = varsOf(ctx, o.vars), R = readers(ctx, o.read, o.flow)
  const seed = (ctx.seed * 6151 + (o.seed ?? 0) * 104729 + 11) >>> 0

  // ---- simulation ------------------------------------------------------------------
  const g = new Gen(label, ctx.data, ctx.host), targets = o.target ? [o.target].flat() : []
  const init = typeof o.init === 'string' || !o.init ? { body: o.init ?? 'pos = inBall(u.xyz)*.5;', form: null } : 'isInit' in o.init ? o.init : { body: '', form: o.init }
  const goalFn = targets.map(t => ({ fn: g.form(t), s: t.strands ?? 1 })), born = init.form ? { fn: g.form(init.form), s: init.form.strands ?? 1 } : null
  const data = o.data ? `const D0=${ctx.data.add(o.data)}u; const DN=${Math.ceil(o.data.length / 4)}u;\n` : ''
  const FNS = `${FORCES}${data}${o.fns ? src(`${label}.fns`, o.fns) : ''}`
  const binds: BindSpec[] = [{ name: 'U', as: 'uniform:SU' }, V.bind, { name: '_S', as: 'rw:array<PState>' }, { name: '_H', as: 'rw:array<vec4f>' }, ...R.binds]
  const nG = Math.max(1, targets.length)
  const sim = await gpu.compute(label, binds, /* wgsl */ `${STATE}${STEP_WGSL}${FORM_WGSL}${V.code}${R.code}${g.code}${FNS}
const n=${n}u; const dt=${dt};
fn _in(id:u32,strands:u32)->In{ var I:In; let per=max(1u,n/strands); I.i=id; I.n=n; I.f=(f32(id)+.5)/f32(n); I.id=id/per; I.strands=strands; I.v=(f32(id%per)+.5)/f32(per);
  I.u=h4(id,U.seed); I.h=h4(I.id,U.seed^0x2545f491u); I.q=vec2f(f32(id*3242174889u),f32(id*2447445414u))*2.3283064365e-10; return I; }
fn _goals(id:u32)->array<vec4f,${nG}>{ var g:array<vec4f,${nG}>; ${goalFn.map((f, k) => `{ let p=${f.fn}(_in(id,${f.s}u)); g[${k}]=vec4f(p.pos,p.w); }`).join(' ')} return g; }
fn _init(id:u32,s:ptr<function,PState>,late:f32){ // born 'late' seconds ago
  let now=T; T=now-late; let h=h4(id,U.seed^0x2545f491u); let u=rnd(); let births=(*s).births;
  var pos=vec3f(0.); var vel=vec3f(0.); var w=1.; var life=1e9; var aux=vec4f(0.);
  let goals=_goals(id); let goal=goals[0].xyz;
  ${born ? `{ let I=_in(id,${born.s}u); let p=${born.fn}(I); pos=p.pos; w=p.w; }` : ''}{${src(`${label}.init`, init.body)}}
  *s=PState(pos+vel*late,life-late,vel,w,aux,late,births+1.,f32(U.slot),f32(U.step)-late/dt); T=now;
}
fn _step(id:u32,s:ptr<function,PState>)->f32{ // returns >=0: reborn, that many seconds ago
  let h=h4(id,U.seed^0x2545f491u); let u=rnd(); let age=(*s).age; let births=(*s).births;
  var pos=(*s).pos; var vel=(*s).vel; var w=(*s).w; var life=(*s).life; var aux=(*s).aux; var acc=vec3f(0.); var cut=false;
  let k=age/max(age+life,1e-6);
  let goals=_goals(id); let goal=goals[0].xyz;
  {${src(`${label}.step`, o.step ?? '')}}
  if(life==0.){ return 0.; }
  if(life<0.){ (*s).life=life; (*s).w=0.; return -1.; }
  vel+=acc*dt; pos+=vel*dt; life-=dt;
  if(life<=0.){ return -life; }
  if(cut){ (*s).cutSlot=f32(U.slot); (*s).cutStep=f32(U.step); }
  (*s).pos=pos; (*s).vel=vel; (*s).w=w; (*s).life=life; (*s).aux=aux; (*s).age=age+dt; return -1.;
}
@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) gid:vec3u){
  let id=gid.x+gid.y*256u*${Math.min(65535, Math.ceil(n / 256))}u; if(id>=n){return;}
  begin(select(1.,0.,U.start==1u)); T=U.time; loadVars(); _seed(id,U.step,U.seed);
  var s:PState;
  if(U.start==1u){ s.cutSlot=-1.; let d=${(o.stagger ?? 0).toFixed(6)}*h1(id^pcg(U.seed)); if(d>0.){ s.life=-d; } else { _init(id,&s,0.); ${o.init ? '' : '_step(id,&s);'} } }
  else { s=_S[id];
    if(s.life<0.){ s.life+=dt; if(s.life>=0.){ _init(id,&s,s.life); } }
    else { let r=_step(id,&s); if(r>=0.){ _init(id,&s,r); } } }
  _S[id]=s;
  let vis=select(0.,max(s.w,0.),s.life>0.);
  _H[id*${ring}u+U.slot%${ring}u]=vec4f(s.pos,select(vis,-vis-1.,s.cutSlot==f32(U.slot)));
}`)

  // ---- light -------------------------------------------------------------------------
  const look = form(/* wgsl */ `
  let N=f32(U.step); let S=_S[id]; let dt=${dt};
  let x=N+(T-U.time)/dt-v*${len * every}.*TRAIL;
  let e=${every}.; let cur=i32(U.slot); let b=min(max(i32(ceil(x/e-1e-4)),min(1,cur)),cur); let a=max(b-1,0);
  w=0.; if(x<-1e-3||cur-a>${ring - 1}){ return Pt(pos,0.,col,0.); }
  let ta=f32(a)*e; let tb=min(f32(b)*e,N); let A=_h(id,a); let B=_h(id,b); var vel=vec3f(0.);
  if(a==b){ pos=B.xyz; w=abs(B.w)-select(0.,1.,B.w<0.); }
  else if(B.w<0.){ // just born (or jumped): go back along its velocity to the birth instant
    if(f32(b)!=S.cutSlot||x<S.cutStep){ return Pt(pos,0.,col,0.); }
    vel=S.vel*dt; if(b<cur){ let C=_h(id,b+1); vel=(C.xyz-B.xyz)/(min(f32(b+1)*e,N)-tb); }
    pos=B.xyz-vel*(tb-x); w=-B.w-1.; vel/=dt; }
  else {
    let d=(B.xyz-A.xyz)/(tb-ta); var ma=d; var mb=d; var ca=false; var cb=false;
    if(A.w>=0.&&a>0&&cur-a+1<${ring}){ let Z=_h(id,a-1); ma=(B.xyz-Z.xyz)/(tb-f32(a-1)*e); ca=true; }
    if(b<cur){ let C=_h(id,b+1); if(C.w>=0.){ mb=(C.xyz-A.xyz)/(min(f32(b+1)*e,N)-ta); cb=true; } }
    if(!cb){ mb=2.*d-ma; } else if(!ca){ ma=2.*d-mb; }
    let L=tb-ta; let q=(x-ta)/L; let q2=q*q; let q3=q2*q;
    pos=A.xyz*(2.*q3-3.*q2+1.)+B.xyz*(3.*q2-2.*q3)+(ma*(q3-2.*q2+q)+mb*(q3-q2))*L;
    vel=mix(ma,mb,q)/dt; w=mix(abs(A.w)-select(0.,1.,A.w<0.),B.w,q); }
  if(!(w>0.)){ return Pt(pos,0.,col,0.); }
  ${tr && tr.taper ? `w*=pow(max(1.-v,0.),${tr.taper.toFixed(4)});` : ''}
  let life=S.life; let age=max(0.,S.age-(N-x)*dt); let k=S.age/max(S.age+S.life,1e-6); let aux=S.aux;
  ${o.draw ? `loadVars();{${src(`${label}.draw`, o.draw)}}` : ''}`,
  { fns: `const TRAIL=${tr ? 1 : 0}.;${STATE}${STEP_WGSL}${V.code}${FNS}fn _h(id:u32,j:i32)->vec4f{ return _H[id*${ring}u+u32(j)%${ring}u]; }\n` })
  const { n: _n, trail: _t, data: _d, ...rest } = o
  const per = Math.max(2, Math.round(o.samples ?? Math.max(4e6 / n, len, 4)))
  const splat = await createSplat(ctx, look, { ...rest, name: label, n: n * per, strands: n, jitter: 1 }, [
    { name: 'U', as: 'uniform:SU', res: U.buf }, { ...V.bind, res: V.buf }, { name: '_S', as: 'read:array<PState>', res: S }, { name: '_H', as: 'read:array<vec4f>', res: H }])

  const groups = Math.ceil(n / 256), gx = Math.min(65535, groups), gy = Math.ceil(groups / gx)
  const warm = Math.round((o.prewarm ?? 0) / dt)
  let N = -1 // steps done, including prewarm; -1 = not initialised
  const go = () => { N++; U.write({ step: N, seed, slot: Math.ceil(N / every), start: N === 0, time: (N - warm) * dt, dt }); sim.dispatch(ctx.enc, sim.bind(U.buf, V.buf, S, H, ...R.res()), gx, gy) }
  const ensure = (f: Frame) => { if (N >= 0) return; V.write(f); for (let k = 0; k <= warm; k++) { go(); ctx.flush() } }
  return {
    step(_e: GPUCommandEncoder, f: Frame) { ensure(f); V.write(f); go() },
    reset() { N = -1 },
    render(_e: GPUCommandEncoder, f: Frame, target: GPUTexture, below: GPUTexture) { ensure(f); V.write(f); return splat.render(ctx.enc, f, target, below) },
    after: splat.after,
    dispose() { splat.dispose?.(); for (const b of [S, H, U.buf, V.buf]) b.destroy() },
  }
}
