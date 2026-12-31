// Small vocabulary shared by all forms: options → WGSL expressions, index remapping, and the two workhorses `surface` and `curve`.
import { form, type Form, type Gen } from '../form.ts'

/** a number, or any WGSL f32 expression: 'P.r', '.5+.1*sin(T)', 'h.x' … */
export type X = number | string
/** a vector: [x,y,z] of X, a number (splat), or a WGSL vec3f expression */
export type V3 = X | X[]
export const x = (v: X): string => (typeof v === 'number' ? (v < 0 ? `(${lit(v)})` : lit(v)) : `f32(${v})`)
const lit = (v: number) => { if (!Number.isFinite(v)) throw new Error(`form option is not a finite number: ${v}`); const s = String(v); return /[.e]/.test(s) ? s : s + '.' }
export const v3 = (v: V3): string => (Array.isArray(v) ? `vec3f(${[0, 1, 2].map(k => x(v[k] ?? 0)).join(',')})` : `vec3f(${x(v).replace(/^f32(\(.*\))$/s, '$1')})`)
/** common options of every library form */
export interface Base {
  /** samples per frame at quality 1 */ n?: number
  /** light multiplier; 1 = tuned to look right with points gain 1 and the film curve */ lum?: X
}

export const UTIL = /* wgsl */ `
/** the sample seen as number i of n, cut into st strands */
fn reIn(I:In,i:u32,n:u32,st:u32,jit:f32)->In{ var J=I; let salt=u32(G.misc.y)*7919u; let per=max(1u,n/st);
  J.i=i; J.n=n; J.f=(f32(i)+.5)/f32(n); J.id=(i/per)%st; J.strands=st;
  J.v=(f32(i%per)+mix(.5,h4(i,salt^0xa511e9b3u).y,jit))/f32(per); J.h=h4(J.id,salt^0x2545f491u);
  J.q=vec2f(f32(i*3242174889u),f32(i*2447445414u))*2.3283064365e-10; return J; }
/** the centre line of a curve form at parameter s */
fn curveIn(I:In,s:f32)->In{ var J=I; J.strands=1u; J.id=0u; J.v=s; J.f=s; J.h=vec4f(.5); J.u=vec4f(.5,.5,0.,.5); return J; }
fn wrap1(x:f32,a:f32,b:f32)->f32{ return a+(b-a)*fract((x-a)/(b-a)); }
/** a normal frame that stays continuous along space curves: columns = side, up, tangent */
fn frameAt(p:vec3f,t:vec3f)->mat3x3f{ let r=normalize(p+vec3f(.031,.17,.043)); let a=normalize(r-t*dot(r,t)+vec3f(1e-6,0.,0.)); return mat3x3f(a,cross(t,a),t); }
`
/** compile a child of a composite form: it keeps its own strand structure unless points() was given an explicit one */
export function kid(g: Gen, f: Form): string {
  g.fns(UTIL, 'util')
  const nm = g.form(f)
  if (!((f.strands ?? 1) > 1)) return nm
  const r = g.id('kid')
  g.code += `fn ${r}(I:In)->Pt{ if(I.strands>1u){return ${nm}(I);} return ${nm}(reIn(I,I.i,I.n,${f.strands}u,${x(f.jitter ?? 1)})); }\n`
  return r
}
/** as kid(), as if the child were alone with samples i of n */
export function part(g: Gen, f: Form): string {
  g.fns(UTIL, 'util')
  const nm = g.form(f), r = g.id('part')
  g.code += `fn ${r}(I:In,i:u32,n:u32)->Pt{ return ${nm}(reIn(I,i,max(n,1u),${Math.max(1, f.strands ?? 1)}u,${x(f.jitter ?? ((f.strands ?? 1) > 1 ? 1 : 0))})); }\n`
  return r
}
export const mk = (o: { n?: number; strands?: number; jitter?: number }, emit: (g: Gen) => string): Form => ({ isForm: true, ...o, emit })
/** a form body with the util functions available */
export const lib = (body: string, o: Parameters<typeof form>[1] = {}): Form => { const f = form(body, o); return { ...f, emit(g) { g.fns(UTIL, 'util'); return f.emit(g) } } }

export interface SurfaceOpts extends Base {
  /** drawn lines: [along b, along a], one number for both, 0 = none */ wire?: number | [number, number]
  /** share of the samples spread as a translucent skin instead of lines, 0..1 */ fill?: X
  /** random thickness, world units */ thick?: X
}
/** A parametric surface. The body reads `a`, `b` (0..1) — and `wired` (bool) — and writes pos (may use w, u, T, P). */
export function surface(body: string, o: SurfaceOpts & { fns?: string; /** is the a / b direction periodic */ closed?: [boolean, boolean]; label?: string } = {}): Form {
  const [nu, nv] = Array.isArray(o.wire) ? o.wire : [o.wire ?? 48, o.wire ?? 48], tot = nu + nv, [ca, cb] = o.closed ?? [true, true]
  return lib(`
  var a=q.x; var b=q.y; var wired=false;
  if(${tot}u>0u&&u.w>=${tot ? x(o.fill ?? 0.4) : '1.'}){ wired=true; let pr=max(1u,n/${Math.max(1, tot)}u); let ln=(i/pr)%${Math.max(1, tot)}u; let s=(f32(i%pr)+.5)/f32(pr);
    if(ln<${nu}u){ a=f32(ln)/${Math.max(1, ca ? nu : nu - 1)}.; b=s; } else { a=s; b=f32(ln-${nu}u)/${Math.max(1, cb ? nv : nv - 1)}.; } }
  ${body}
  pos+=${x(o.thick ?? 0)}*gauss3(u); w*=${x(o.lum ?? 1)};`, { n: o.n ?? 2e6, fns: o.fns, label: o.label })
}
export interface CurveOpts extends Base {
  /** number of fibres in the bundle; 1 = a single line */ strands?: number
  /** bundle radius, world units */ spread?: X
  /** turns the fibres make around the bundle; keep it whole on closed curves */ twist?: X
  /** 0 = regular dots, 1 = continuous */ jitter?: number
}
/** A parametric curve drawn as a bundle of fibres. The body reads `s` (0..1) — and h, id per fibre — and writes pos. */
export function curve(body: string, o: CurveOpts & { fns?: string; label?: string } = {}): Form {
  return lib(`
  let s=v; ${body}
  if(strands>1u){ let an=TAU*(h.x+${x(o.twist ?? 3)}*s); let rr=${x(o.spread ?? 0.06)}*sqrt(h.y); pos+=rr*vec3f(cos(an),sin(an),sin(an+TAU*h.z)); w*=.3+1.4*h.w*h.w; }
  w*=${x(o.lum ?? 1)};`, { n: o.n ?? 1.5e6, strands: o.strands ?? 90, jitter: o.jitter, fns: o.fns, label: o.label })
}
