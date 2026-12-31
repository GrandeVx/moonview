// Strange attractors, chaos games, fractal surfaces. Stateless: every sample iterates from its own hashed seed.
import type { Form } from '../form.ts'
import { lib, x, type X, type Base } from './util.ts'

const L = (o: Base, k: number) => `${x(o.lum ?? 1)}*${k}`

/** derivative of p · dt · scale · centre · seed spread · params */
const ODE: Record<string, { d: string; dt: number; s: number; c: number[]; seed?: number; at?: number[]; p: number[]; rot?: string; /** exposure */ k?: number }> = {
  lorenz: { d: 'vec3f(A*(p.y-p.x),p.x*(B-p.z)-p.y,p.x*p.y-C0*p.z)', dt: 0.008, k: 0.24, s: 0.036, c: [0, 0, 25], seed: 6, at: [0, 1, 24], p: [10, 28, 8 / 3], rot: 'p.xzy' },
  aizawa: { d: 'vec3f((p.z-B)*p.x-D*p.y,D*p.x+(p.z-B)*p.y,C0+A*p.z-p.z*p.z*p.z/3.-dot(p.xy,p.xy)*(1.+E*p.z)+F*p.z*p.x*p.x*p.x)', dt: 0.018, k: 0.36, s: 0.56, c: [0, 0, 0.6], seed: 0.25, at: [0.1, 0, 0.1], p: [0.95, 0.7, 0.6, 3.5, 0.25, 0.1], rot: 'p.xzy' },
  thomas: { d: 'vec3f(sin(p.y)-A*p.x,sin(p.z)-A*p.y,sin(p.x)-A*p.z)', dt: 0.08, s: 0.22, c: [0, 0, 0], seed: 2.5, p: [0.19] },
  halvorsen: { d: 'vec3f(-A*p.x-4.*p.y-4.*p.z-p.y*p.y,-A*p.y-4.*p.z-4.*p.x-p.z*p.z,-A*p.z-4.*p.x-4.*p.y-p.x*p.x)', dt: 0.005, s: 0.085, c: [-3, -3, -3], seed: 1, at: [-1, 0, 0], p: [1.4] },
  rossler: { d: 'vec3f(-p.y-p.z,p.x+A*p.y,B+p.z*(p.x-C0))', dt: 0.03, k: 0.16, s: 0.075, c: [0.5, -1, 5], seed: 2, at: [2, 2, 0], p: [0.2, 0.2, 5.7], rot: 'p.xzy' },
  dadras: { d: 'vec3f(p.y-A*p.x+B*p.y*p.z,C0*p.y-p.x*p.z+p.z,D*p.x*p.y-E*p.z)', dt: 0.01, s: 0.085, c: [0, 0, 0], seed: 1.5, at: [1, 1, 1], p: [3, 2.7, 1.7, 2, 9] },
  chen: { d: 'vec3f(A*(p.y-p.x),(C0-A)*p.x-p.x*p.z+C0*p.y,p.x*p.y-B*p.z)', dt: 0.003, k: 0.13, s: 0.036, c: [0, 0, 24], seed: 4, at: [3, 3, 20], p: [35, 3, 28], rot: 'p.xzy' },
}
export type AttractorName = 'lorenz' | 'aizawa' | 'thomas' | 'halvorsen' | 'rossler' | 'dadras' | 'chen' | 'clifford' | 'dejong' | 'svensson'
const MAPS: Record<string, { m: string; s: number; p: number[] }> = {
  clifford: { m: 'vec2f(sin(A*p.y)+C0*cos(A*p.x),sin(B*p.x)+D*cos(B*p.y))', s: 0.42, p: [-1.4, 1.6, 1, 0.7] },
  dejong: { m: 'vec2f(sin(A*p.y)-cos(B*p.x),sin(C0*p.x)-cos(D*p.y))', s: 0.44, p: [1.4, -2.3, 2.4, -2.1] },
  svensson: { m: 'vec2f(D*sin(A*p.x)-sin(B*p.y),C0*cos(A*p.x)+cos(B*p.y))', s: 0.36, p: [1.4, 1.56, 1.4, -1.56] },
}
/**
 * Strange attractor. Flows (lorenz, aizawa, thomas, halvorsen, rossler, dadras, chen) are drawn as `strands` trajectories of `steps` integration steps after `settle`;
 * maps (clifford, dejong, svensson) as clouds, lifted into 3D by their previous iterate × `depth`.
 * `params` override the classic constants (numbers or expressions: animate them!). `pulse` 0..1 lets light run along the trajectories.
 */
export function attractor(name: AttractorName = 'lorenz', o: Base & { params?: X[]; strands?: number; steps?: number; settle?: number; scale?: X; pulse?: X; speed?: X; depth?: X } = {}): Form {
  const letters = ['A', 'B', 'C0', 'D', 'E', 'F']
  const lets = (p: number[]) => p.map((d, k) => `let ${letters[k]}=${x(o.params?.[k] ?? d)};`).join(' ')
  const M = MAPS[name]
  if (M) return lib(`${lets(M.p)} var p=(h4(i,41u).xy-.5)*2.; var p1=p; for(var j=0;j<${o.settle ?? 24}+i32(i&15u);j++){ p1=p; p=${M.m}; }
  pos=vec3f(p,p1.x*${x(o.depth ?? 0.8)})*${M.s}*${x(o.scale ?? 1)}; if(!(dot(pos,pos)<16.)){w=0.;} else { w=${L(o, 0.3)}; }`, { n: o.n ?? 4e6, label: name })
  const a = ODE[name]; if (!a) throw new Error(`unknown attractor "${name}" — ${[...Object.keys(ODE), ...Object.keys(MAPS)].join(', ')}`)
  const S = o.steps ?? 160, step = (dt: string) => `{ let p0=p; let k1=${a.d}; p=p0+k1*${dt}*.5; let k2=${a.d}; p=p0+k2*${dt}; }`
  return lib(`${lets(a.p)} let dt=${x(a.dt)}; var p=vec3f(${(a.at ?? [0, 0, 0]).map(x)})+(h.xyz-.5)*2.*${x(a.seed ?? 1)}; for(var j=0;j<${o.settle ?? 180}+i32(h.w*60.);j++) ${step('dt')}
  let st=v*${S}.; let k9=i32(st); for(var j=0;j<k9;j++) ${step('dt')} ${step('(dt*fract(st))')}
  p=(p-vec3f(${a.c.map(x)}))*${a.s}*${x(o.scale ?? 1)}; if(!(dot(p,p)<25.)){w=0.;} else { pos=${a.rot ?? 'p'}; let pu=${x(o.pulse ?? 0.7)}; w=${L(o, a.k ?? 0.3)}*(1.-pu+pu*3.*pow(fract(v+h.w-T*${x(o.speed ?? 0.25)}),4.))*ss(0.,.05,v)*ss(0.,.05,1.-v); }`,
    { n: o.n ?? 2e6, strands: o.strands ?? 1800, label: name })
}

/** affine [a,b,c,d,e,f] (x'=ax+by+e, y'=cx+dy+f) with optional probability and variation weights */
export interface Affine { m: [number, number, number, number, number, number]; p?: number; v?: Record<string, number>; /** 0..1, becomes depth */ z?: number }
const V: Record<string, string> = {
  linear: 'p', sinusoidal: 'sin(p)', spherical: 'p/(r2+1e-6)', swirl: 'vec2f(p.x*sin(r2)-p.y*cos(r2),p.x*cos(r2)+p.y*sin(r2))', horseshoe: 'vec2f((p.x-p.y)*(p.x+p.y),2.*p.x*p.y)/r1', polar: 'vec2f(th/PI,r1-1.)',
  handkerchief: 'r1*vec2f(sin(th+r1),cos(th-r1))', heart: 'r1*vec2f(sin(th*r1),-cos(th*r1))', disc: 'th/PI*vec2f(sin(PI*r1),cos(PI*r1))', spiral: 'vec2f(cos(th)+sin(r1),sin(th)-cos(r1))/r1', hyperbolic: 'vec2f(sin(th)/r1,r1*cos(th))',
  diamond: 'vec2f(sin(th)*cos(r1),cos(th)*sin(r1))', julia: 'sqrt(r1)*cs(th*.5+PI*f32(hs.y&1u))', bubble: 'p*4./(r2+4.)', fisheye: '2./(r1+1.)*p.yx', bent: 'vec2f(select(p.x,2.*p.x,p.x<0.),select(p.y,p.y*.5,p.y<0.))',
}
const FLAMES: Record<string, { t: Affine[]; s: number; c: [number, number]; sym?: number }> = {
  nebula: {s: 0.55,c: [0.21,-0.19],t: [{m: [1.03,-0.78,0.7,1.03,-0.5,0.4],v: {handkerchief: 0.47},z: 0},{m: [-0.88,0.34,-0.48,-0.88,-0.12,0.56],v: {polar: 0.96},z: 0.5},{m: [0.7,0.68,-0.55,0.7,0.02,0.53],v: {spiral: 0.41,linear: 0.33},z: 1}]},
  silk: {s: 0.59,c: [-0.2,-0.35],t: [{m: [1.13,0.5,-0.55,1.13,-0.32,-0.41],v: {spiral: 0.42,linear: 0.32,horseshoe: 0.21},z: 0},{m: [0.16,0.89,-1.18,0.16,-0.49,-0.22],v: {disc: 0.99,linear: 0.35},z: 1}]},
  swirl: {s: 0.8,c: [-0.01,-0.09],t: [{m: [-0.85,0.81,-0.77,-0.85,-0.43,-0.52],v: {heart: 0.6},z: 0},{m: [-0.87,-0.3,0.54,-0.87,0.11,-0.72],v: {swirl: 0.62,linear: 0.19},z: 1}]},
  orbit: {s: 0.44,c: [-0.06,-0.11],t: [{m: [-0.57,1.03,-0.98,-0.57,0.47,-0.22],v: {bubble: 0.99},z: 0},{m: [1.02,1.04,-0.8,1.02,-0.12,-0.77],v: {swirl: 0.93},z: 0.5},{m: [0,0.7,-0.59,0,-0.3,-0.28],v: {heart: 0.43,linear: 0.39},z: 1}]},
  wings: {s: 0.27,c: [0.41,-0.32],t: [{m: [-0.71,0.35,-0.46,-0.71,0.7,-0.03],v: {diamond: 0.72,linear: 0.09},z: 0},{m: [-0.65,0.56,-0.29,-0.65,0.32,0.65],v: {spiral: 0.95,swirl: 0.19},z: 0.5},{m: [0.55,0.46,-0.27,0.55,-0.53,0.31],v: {spherical: 0.55,disc: 0.39},z: 1}]},
  spark: {s: 1.29,c: [-0.09,0.16],t: [{m: [-0.27,0.45,-0.71,-0.27,-0.36,0.41],v: {diamond: 0.64,julia: 0.15},z: 0},{m: [-0.79,-0.31,0.57,-0.79,0.46,0.09],v: {fisheye: 0.41},z: 0.5},{m: [-0.32,-0.92,0.82,-0.32,0.17,0.11],v: {bubble: 0.92,linear: 0.45},z: 1}]},
  beads: {s: 1.44,c: [-0.36,0.11],t: [{m: [-1.21,-0.39,0.34,-1.21,-0.75,0.48],v: {polar: 0.58,linear: 0.44},z: 0},{m: [-0.12,0.83,-0.99,-0.12,-0.73,0.22],v: {bubble: 0.75},z: 1}]},
  sierpinski: { s: 0.95, c: [0, 0.18], t: [{ m: [0.5, 0, 0, 0.5, 0, 0.5], z: 0.5 }, { m: [0.5, 0, 0, 0.5, -0.433, -0.25], z: 0 }, { m: [0.5, 0, 0, 0.5, 0.433, -0.25], z: 1 }] },
  fern: { s: 0.178, c: [0.3, 5], t: [{ m: [0, 0, 0, 0.16, 0, 0], p: 0.02, z: 0.5 }, { m: [0.85, 0.04, -0.04, 0.85, 0, 1.6], p: 0.84, z: 0.5 }, { m: [0.2, -0.26, 0.23, 0.22, 0, 1.6], p: 0.07, z: 0 }, { m: [-0.15, 0.28, 0.26, 0.24, 0, 0.44], p: 0.07, z: 1 }] },
  dragon: { s: 1.05, c: [0.42, 0.18], t: [{ m: [0.5, -0.5, 0.5, 0.5, 0, 0], z: 0 }, { m: [-0.5, -0.5, 0.5, -0.5, 1, 0], z: 1 }] },
}
/** Flame / iterated function system by stateless chaos game: preset name or your own affine list with nonlinear variations (`v:{swirl:.4,linear:.6}`; ${Object.keys(V).join(', ')}). `spin` turns the maps with T; `depth` lifts colours into 3D. */
export function flame(preset: 'nebula' | 'silk' | 'swirl' | 'orbit' | 'wings' | 'spark' | 'beads' | 'sierpinski' | 'fern' | 'dragon' | Affine[] = 'nebula', o: Base & { iterations?: number; scale?: X; depth?: X; spin?: X; symmetry?: number; center?: [number, number] } = {}): Form {
  const F = typeof preset === 'string' ? FLAMES[preset] : { t: preset, s: 0.6, c: [0, 0] as [number, number], sym: 1 }
  if (!F) throw new Error(`unknown flame "${preset}" — ${Object.keys(FLAMES).join(', ')}`)
  const tot = F.t.reduce((a, t) => a + (t.p ?? 1), 0), sym = o.symmetry ?? F.sym ?? 1, soft = typeof preset === 'string' && ['sierpinski', 'fern', 'dragon'].includes(preset); let acc = 0
  const cases = F.t.map((t, k) => {
    acc += (t.p ?? 1) / tot; const [a, b, c, d, e, g] = t.m.map(x), vs = Object.entries(t.v ?? { linear: 1 })
    const s = vs.map(([nm, wt]) => { if (!V[nm]) throw new Error(`unknown variation "${nm}" — ${Object.keys(V).join(', ')}`); return `${x(wt)}*(${V[nm]})` }).join('+')
    return `${k ? 'else ' : ''}if(cx<${k === F.t.length - 1 ? '2.' : x(acc)}){ p=vec2f(${a}*p.x+${b}*p.y+${e},${c}*p.x+${d}*p.y+${g}); ${soft ? '' : `p=rot(p,spn*${x(k % 2 ? -0.7 : 1)});`} ${vs.length === 1 && vs[0][0] === 'linear' && vs[0][1] === 1 ? '' : `let r2=dot(p,p); let r1=sqrt(r2)+1e-6; let th=atan2(p.x,p.y); p=${s};`} zc=mix(zc,${x(t.z ?? k / Math.max(1, F.t.length - 1))},.5); }`
  }).join('\n')
  return lib(`var hs=pcg4(vec4u(i,G.misc.y32,5u,9u)); var p=(vec2f(hs.xy)*2.3283064365e-10-.5)*2.; var zc=.5; let spn=${x(o.spin ?? 0.12)}*${soft ? '0.' : 'sin(T*.6)'};
  for(var j=0u;j<${o.iterations ?? 28}u+(i&7u);j++){ if((j&3u)==0u){hs=pcg4(hs+vec4u(j,i,3u,1u));} let cx=f32(hs[j&3u]>>8u)/16777216.;\n${cases}\n if(!(dot(p,p)<1e8)){ p=vec2f(.1); } }
  p=(p-vec2f(${F.c.map(x)}))*${F.s}*${x(o.scale ?? 1)}; pos=vec3f(p,(zc-.5)*${x(o.depth ?? 0.6)}); ${sym > 1 ? `pos=rotZ(pos,TAU*floor(h1(i+5u)*${sym}.)/${sym}.);` : ''} w=${L(o, soft ? 0.12 : 0.3)}*exp(-max(0.,dot(p,p)-1.2)*1.5);`.replace('G.misc.y32', 'u32(G.misc.y)'), { n: o.n ?? 4e6, label: 'flame' })
}

const TRACE = (de: string, steps: number, R: string) => `
  let p9=onSphere(q)*${R}*1.15; let t9=onSphere(u.xy)*${R}*pow(u.z,.4)*.98; let rd9=normalize(t9-p9); var tt9=0.; var hit9=vec2f(1.); var P9=p9; for(var j=0;j<${steps};j++){ P9=p9+rd9*tt9; hit9=${de}; if(hit9.x<.0015||tt9>${R}*2.4){break;} tt9+=hit9.x*.9; }
  let ao9=1.-f32(0)*0.; pos=P9; w=step(hit9.x,.003)*ao9;`
/** Mandelbulb: rays from everywhere, light where they land. `power` 2..12 (animate it). `cut` 0..1 opens the front. */
export const mandelbulb = (o: Base & { power?: X; r?: X; iterations?: number; cut?: X } = {}): Form => lib(`let pw=${x(o.power ?? 8)}; ${TRACE(`bulbDE(P9,pw,${o.iterations ?? 6})`, 40, '1.2')} w*=${L(o, 0.5)}*(.25+1.5*hit9.y); ${o.cut !== undefined ? `if(pos.z>1.2*(1.-1.2*${x(o.cut)})){w=0.;}` : ''} pos=rotX(pos,-PI*.5)*${x(o.r ?? 0.8)};`,
  { n: o.n ?? 1.8e6, label: 'mandelbulb', fns: `fn bulbDE(p:vec3f,pw:f32,it:i32)->vec2f{ var z=p; var dr=1.; var r=length(z); var tr=1.; for(var j=0;j<it;j++){ if(r>2.){break;} let th=acos(clamp(z.z/max(r,1e-6),-1.,1.))*pw; let ph=atan2(z.y,z.x)*pw; dr=pow(r,pw-1.)*pw*dr+1.; z=pow(r,pw)*vec3f(sin(th)*cos(ph),sin(ph)*sin(th),cos(th))+p; r=length(z); tr=min(tr,abs(r-.6)*1.6); } return vec2f(.5*log(max(r,1.0001))*r/dr,tr); }` })
/** Quaternion Julia set z²+c, a smooth fractal shell. `c` four numbers/expressions; the 4th axis is sliced at `slice`. Slowly breathing by default. */
export const julia = (o: Base & { c?: [X, X, X, X]; r?: X; slice?: X; cut?: X } = {}): Form => lib(`let c9=vec4f(${(o.c ?? ['-.291+.06*sin(T*.4)', '-.399+.05*cos(T*.31)', '.339+.06*sin(T*.23)', '.437']).map(x)}); let sl9=${x(o.slice ?? 0)}; ${TRACE('qjuliaDE(P9,c9,sl9)', 44, '1.35')} w*=${L(o, 0.5)}*(.3+1.6*hit9.y); ${o.cut !== undefined ? `if(pos.z>1.35*(1.-1.2*${x(o.cut)})){w=0.;}` : ''} pos*=${x(o.r ?? 0.72)};`,
  { n: o.n ?? 2e6, label: 'julia', fns: `fn qjuliaDE(p:vec3f,c:vec4f,sl:f32)->vec2f{ var z=vec4f(p,sl); var m2=dot(z,z); var d2=1.; var tr=1.; for(var j=0;j<11;j++){ d2*=4.*m2; z=vec4f(z.x*z.x-dot(z.yzw,z.yzw),2.*z.x*z.yzw)+c; m2=dot(z,z); tr=min(tr,m2); if(m2>16.){break;} } if(m2<4.){return vec2f(0.,sqrt(tr));} return vec2f(.25*sqrt(m2/d2)*log(m2),sqrt(tr)); }` })
