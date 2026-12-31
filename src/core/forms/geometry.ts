// Curves and surfaces of mathematics.
import type { Form } from '../form.ts'
import { lib, surface, curve, x, type X, type Base, type SurfaceOpts, type CurveOpts } from './util.ts'

type S = SurfaceOpts; type C = CurveOpts
const L = (o: Base, k: number) => `${x(o.lum ?? 1)}*${k}`

/** Sphere of meridians, parallels and translucent skin. `solid` 1 fills the ball instead. */
export const sphere = (o: S & { r?: X; solid?: X } = {}): Form => surface(`let th=select(acos(1.-2.*b),PI*b,wired); pos=${x(o.r ?? 0.8)}*vec3f(sin(th)*cos(TAU*a),cos(th),sin(th)*sin(TAU*a));${o.solid !== undefined ? `pos*=mix(1.,pow(u.x,1./3.),${x(o.solid)});` : ''}`,
  { wire: [48, 32], fill: 0.35, n: 2e6, ...o, lum: L(o, 0.5), closed: [true, false], label: 'sphere' })
/** A small ball of light: a head, a sun, a seed. */
export const dot = (o: Base & { r?: X; soft?: X } = {}): Form => lib(`pos=inBall(u.xyz)*${x(o.r ?? 0.02)}+gauss3(h4(i,3u))*${x(o.soft ?? 0)}; w=${L(o, 0.02)};`, { n: o.n ?? 1e5, label: 'dot' })
/** A living membrane: sphere folded by flow so that light gathers in caustics. `folds` strength, `amp` relief, `layers` nested skins. */
export const shell = (o: Base & { r?: X; folds?: X; amp?: X; freq?: X; layers?: number; speed?: X; wire?: X } = {}): Form => lib(`
  let ly=f32(i%${o.layers ?? 3}u); var d=onSphere(q); let wr=${x(o.wire ?? 0.35)};
  if(u.w<wr){ let pr=max(1u,n/90u); let ln=f32((i/pr)%90u); let s=f32(i%pr)/f32(pr); if(ln<50.){d=onSphere(vec2f(s,ln/50.));}else{d=onSphere(vec2f((ln-49.5)/40.,s));} }
  let tt=T*${x(o.speed ?? 0.25)}+ly*7.3; let e=normalize(d+${x(o.folds ?? 0.5)}*.42*curl(d*${x(o.freq ?? 1.2)}+vec3f(0.,tt,0.)));
  let R=${x(o.r ?? 0.8)}*(1.-.17*ly); pos=e*R*(1.+${x(o.amp ?? 0.22)}*(noise(e*1.7+vec3f(tt,3.,0.))+.4*noise(e*4.1-vec3f(0.,tt,0.)))); w=${L(o, 0.5)};`, { n: o.n ?? 2.5e6, label: 'shell' })
/** Torus. `wind` tilts the lines so they wrap diagonally (whole numbers close up). */
export const torus = (o: S & { R?: X; r?: X; wind?: X } = {}): Form => surface(`let A=TAU*(a+b*${x(o.wind ?? 0)}); let B=TAU*(b+a*${x(o.wind ?? 0)}); let R=${x(o.R ?? 0.62)}; let r=${x(o.r ?? 0.24)}; pos=vec3f((R+r*cos(B))*cos(A),r*sin(B),(R+r*cos(B))*sin(A));`,
  { wire: [72, 28], fill: 0.35, ...o, lum: L(o, 0.5), label: 'torus' })
/** (p,q) torus knot as a cable of fibres. */
export const knot = (o: C & { p?: X; q?: X; R?: X; r?: X } = {}): Form => curve(`let pp=TAU*s*${x(o.p ?? 2)}; let qq=TAU*s*${x(o.q ?? 5)}; let rr=${x(o.R ?? 0.55)}+${x(o.r ?? 0.24)}*cos(qq); pos=vec3f(rr*cos(pp),rr*sin(pp),${x(o.r ?? 0.24)}*sin(qq)*1.3);`,
  { spread: 0.07, twist: 4, ...o, lum: L(o, 0.45), label: 'knot' })
/** The trefoil: sin a + 2 sin 2a, cos a − 2 cos 2a, −sin 3a. */
export const trefoil = (o: C & { r?: X } = {}): Form => curve(`let aa=TAU*s; pos=vec3f(sin(aa)+2.*sin(2.*aa),cos(aa)-2.*cos(2.*aa),-sin(3.*aa)*1.2)*${x(o.r ?? 0.85)}/3.;`, { spread: 0.1, twist: 3, strands: 140, ...o, lum: L(o, 0.5), label: 'trefoil' })
/** x=sin(at+φ₀) y=sin(bt+φ₁) z=sin(ct+φ₂). Fibres are neighbouring phases, so the bundle opens into ribbons; `spread` 0 = one line. */
export const lissajous = (o: C & { a?: X; b?: X; c?: X; phases?: [X, X, X]; r?: X; ribbon?: X } = {}): Form => {
  const ph = o.phases ?? [0, 0.7, 1.9]
  return curve(`let aa=TAU*s; let dp=(h.x-.5)*${x(o.ribbon ?? 0.35)}*step(1.5,f32(strands)); pos=${x(o.r ?? 0.8)}*vec3f(sin(aa*${x(o.a ?? 3)}+${x(ph[0])}+dp),sin(aa*${x(o.b ?? 4)}+${x(ph[1])}),sin(aa*${x(o.c ?? 5)}+${x(ph[2])}-dp)*.7);`,
    { spread: 0.004, strands: 120, ...o, lum: L(o, 0.4), label: 'lissajous' })
}
/** Rose r=cos(kθ), nested from the centre outwards. k = n/d gives (interlaced) petals; `d` = turns needed to close. */
export const rose = (o: C & { k?: X; d?: X; r?: X; relief?: X } = {}): Form => curve(`let th=TAU*s*${x(o.d ?? 1)}; let sc=(f32(id)+1.)/f32(strands); let rr=cos(${x(o.k ?? 7)}*th); pos=vec3f(rr*cs(th),0.)*${x(o.r ?? 0.9)}*sc; pos.z=${x(o.relief ?? 0.35)}*(rr*rr*sc*sc-.5*sc); w=.15+sc;`,
  { strands: 34, jitter: 0, n: 1.2e6, ...o, spread: o.spread ?? 0, lum: L(o, 0.25), label: 'rose' })
/** Hypotrochoid: a pen in a gear of radius r rolling inside R. `d` pen offset, drawn for a family of offsets. */
export const spirograph = (o: C & { R?: X; r?: X; d?: X; turns?: X; size?: X; relief?: X } = {}): Form => curve(`let R=${x(o.R ?? 21)}; let r=${x(o.r ?? 8)}; let dd=${x(o.d ?? 9)}*(1.-.9*h.w*step(1.5,f32(strands))*f32(id)/f32(strands)/max(h.w,1e-3)); let th=TAU*s*${x(o.turns ?? 8)}; let kk=(R-r)/r; pos=vec3f((R-r)*cs(th)+dd*vec2f(cos(kk*th),-sin(kk*th)),0.)*${x(o.size ?? 0.92)}/(abs(R-r)+${x(o.d ?? 9)}); pos.z=${x(o.relief ?? 0.12)}*sin(kk*th);`,
  { strands: 14, jitter: 0, ...o, spread: o.spread ?? 0, lum: L(o, 0.45), label: 'spirograph' })
/** 3D superformula (Gielis). m lobes, n1 pinch, n2/n3 shape; second set for the vertical profile. */
export const superformula = (o: S & { m?: X; n1?: X; n2?: X; n3?: X; M?: X; N1?: X; N2?: X; N3?: X; r?: X } = {}): Form => surface(`let A=TAU*a-PI; let B=PI*b-PI*.5;
  let r1=superR(A,${x(o.m ?? 6)},${x(o.n1 ?? 1)},${x(o.n2 ?? 1)},${x(o.n3 ?? 6)}); let r2=superR(B,${x(o.M ?? 3)},${x(o.N1 ?? 1)},${x(o.N2 ?? 1)},${x(o.N3 ?? 1)}); pos=${x(o.r ?? 0.78)}*vec3f(r1*cos(A)*r2*cos(B),r2*sin(B),r1*sin(A)*r2*cos(B));`,
  { wire: [120, 60], fill: 0.35, ...o, lum: L(o, 0.4), closed: [true, false], fns: 'fn superR(t:f32,m:f32,n1:f32,n2:f32,n3:f32)->f32{ return pow(pow(abs(cos(m*t*.25)),n2)+pow(abs(sin(m*t*.25)),n3)+1e-6,-1./n1); }', label: 'superformula' })
/** Real spherical harmonic |Y_l^m| as a radial solid; `base` adds a sphere under it (vibrating planet), `amp` scales the wave. */
export const harmonics = (o: S & { l?: X; m?: X; r?: X; base?: X; amp?: X } = {}): Form => surface(`let th=select(acos(1.-2.*b),PI*b,wired); let fi=TAU*a; let Y=sphHarm(i32(round(${x(o.l ?? 5)})),i32(round(${x(o.m ?? 3)})),cos(th),fi);
  pos=(${x(o.base ?? 0)}+${x(o.amp ?? 1.25)}*${o.base === undefined ? 'abs(Y)' : 'Y'})*${x(o.r ?? 1)}*vec3f(sin(th)*cos(fi),cos(th),sin(th)*sin(fi));`,
  { wire: [120, 90], fill: 0.4, ...o, lum: L(o, 0.4), closed: [true, false], label: 'harmonics', fns: HARM })
const HARM = `
/** normalised real spherical harmonic; m<0 = sine family */
fn sphHarm(l:i32,m0:i32,ct:f32,fi:f32)->f32{ let m=min(abs(m0),l); let st=sqrt(max(0.,1.-ct*ct)); var pm=1.; for(var j=1;j<=m;j++){ pm*=-f32(2*j-1)*st; }
  var p=pm; if(l>m){ var p0=pm; var p1=ct*f32(2*m+1)*pm; for(var j=m+2;j<=l;j++){ let p2=(ct*f32(2*j-1)*p1-f32(j+m-1)*p0)/f32(j-m); p0=p1; p1=p2; } p=p1; }
  var nf=f32(2*l+1)/(4.*PI); for(var j=l-m+1;j<=l+m;j++){ nf/=f32(j); } let k=sqrt(nf)*p; if(m==0){return k;} return 1.41421356*k*select(sin(f32(m)*fi),cos(f32(m)*fi),m0>0); }`

/** Hydrogen orbital: samples distributed as |ψ_nlm|² (real form; m<0 = sine). Integers, fixed at compile time — morph() between orbitals. `cut` 0..1 removes a wedge to look inside. */
export function orbital(o: Base & { /** principal quantum number n (n is the sample count) */ N?: number; l?: number; m?: number; r?: X; cut?: X } = {}): Form {
  const N = o.N ?? 5, l = Math.min(o.l ?? 3, N - 1), m = Math.max(-l, Math.min(l, o.m ?? 1)), am = Math.abs(m), K = 512, data = new Float32Array(K * 4)
  const inv = (pdf: (t: number) => number, a: number, b: number, ch: number, scaleBy?: (cdfAt: (p: number) => number) => number) => {
    const M = 8192, c = new Float64Array(M + 1); for (let k = 0; k < M; k++) c[k + 1] = c[k] + Math.max(0, pdf(a + (b - a) * (k + 0.5) / M))
    const at = (p: number) => { let lo = 0, hi = M; const y = p * c[M]; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (c[mid] <= y) lo = mid; else hi = mid } return a + (b - a) * (lo + (y - c[lo]) / Math.max(1e-300, c[hi] - c[lo])) / M }
    const s = scaleBy ? scaleBy(at) : 1; for (let k = 0; k < K; k++) data[k * 4 + ch] = at(k / (K - 1) * 0.9998 + 0.0001) * s
  }
  const lag = (k: number, al: number, r: number) => { let a = 1, b = 1 + al - r; if (!k) return a; for (let j = 1; j < k; j++) { const c = ((2 * j + 1 + al - r) * b - (j + al) * a) / (j + 1); a = b; b = c } return b }
  const leg = (ct: number) => { let pm = 1; const st = Math.sqrt(1 - ct * ct); for (let j = 1; j <= am; j++) pm *= -(2 * j - 1) * st; if (l === am) return pm; let a = pm, b = ct * (2 * am + 1) * pm; for (let j = am + 2; j <= l; j++) { const c = (ct * (2 * j - 1) * b - (j + am - 1) * a) / (j - am); a = b; b = c } return b }
  inv(r => (r ** (l + 1) * Math.exp(-r / 2) * lag(N - l - 1, 2 * l + 1, r)) ** 2, 0, N * 9 + 12, 0, at => 1 / at(0.97))
  inv(ct => leg(ct) ** 2, -1, 1, 1)
  inv(p => (m === 0 ? 1 : m > 0 ? Math.cos(m * p) ** 2 : Math.sin(m * p) ** 2), 0, 2 * Math.PI, 2)
  return lib(`let tr=h4(i,31u); let c3=clamp(vec3f(fract(q.x+tr.w*.002),tr.y,tr.z)*511.,vec3f(0.),vec3f(510.999)); let c0=vec3u(c3); let fc=fract(c3);
  let ct=clamp(mix(DATA[D0+c0.y].y,DATA[D0+c0.y+1u].y,fc.y),-1.,1.); let fi=mix(DATA[D0+c0.z].z,DATA[D0+c0.z+1u].z,fc.z); let rr=mix(DATA[D0+c0.x].x,DATA[D0+c0.x+1u].x,fc.x)*${x(o.r ?? 0.85)};
  let st=sqrt(max(0.,1.-ct*ct)); pos=rr*vec3f(st*cos(fi),ct,st*sin(fi)); w=${L(o, 0.2)}; ${o.cut !== undefined ? `let cw=${x(o.cut)}*PI*.5; if(abs(atan2(pos.x,pos.z))<cw){w=0.;}` : ''}`, { n: o.n ?? 4e6, data, label: 'orbital' })
}
/** Helix bundle around y: `count` interleaved strands. */
export const helix = (o: C & { turns?: X; r?: X; height?: X; count?: number } = {}): Form => curve(`let c0=f32(id%${o.count ?? 3}u)/${o.count ?? 3}.; let an=TAU*(s*${x(o.turns ?? 4)}+c0); pos=vec3f(${x(o.r ?? 0.35)}*cos(an),(s-.5)*${x(o.height ?? 1.55)},${x(o.r ?? 0.35)}*sin(an));`,
  { spread: 0.03, strands: 120, twist: 10, ...o, lum: L(o, 0.4), label: 'helix' })
/** DNA: two backbones and `pairs` rungs. */
export const doubleHelix = (o: Base & { turns?: X; r?: X; height?: X; pairs?: number; spread?: X } = {}): Form => lib(`
  let R=${x(o.r ?? 0.34)}; let H=${x(o.height ?? 1.55)}; let tn=${x(o.turns ?? 2.5)}; let gs=inBall(u.xyz); let tk=${x(o.spread ?? 0.035)};
  if(u.w<.5){ let s=q.x; let sd=f32(i&1u); let an=TAU*(tn*s+sd*.38); let c2=vec3f(R*cos(an),(s-.5)*H,R*sin(an)); let wv=TAU*(s*60.+floor(h1(i)*9.)/9.); pos=c2+tk*(vec3f(cos(an)*cos(wv),sin(wv),sin(an)*cos(wv))+gs*.25); w=1.; }
  else { let k=f32(i%${o.pairs ?? 26}u)+.5; let s=k/${o.pairs ?? 26}.; let a0=TAU*tn*s; let a1=TAU*(tn*s+.38); let y=(s-.5)*H; let e=q.y; let gap=smoothstep(.0,.035,abs(e-.5)); let k1=floor(h1(i+77u)*5.)/5.*TAU;
    pos=mix(vec3f(R*cos(a0),y,R*sin(a0)),vec3f(R*cos(a1),y,R*sin(a1)),e)+tk*.45*vec3f(cos(k1+e*20.),sin(k1+e*20.),cos(k1)); w=.8*gap; } w*=${L(o, 0.22)};`, { n: o.n ?? 1.5e6, label: 'doubleHelix' })
/** Cone, apex up. `flare` ≠ 1 curves the wall. */
export const cone = (o: S & { r?: X; height?: X; flare?: X } = {}): Form => surface(`let rr=${x(o.r ?? 0.6)}*pow(b,${x(o.flare ?? 1)}); pos=vec3f(rr*cos(TAU*a),(.5-b)*${x(o.height ?? 1.5)},rr*sin(TAU*a));`, { wire: [60, 40], fill: 0.3, ...o, lum: L(o, 0.4), closed: [true, false], label: 'cone' })
/** Horn / trumpet bell: exponential flare opening downwards, with an optional curl of the tube. */
export const horn = (o: S & { r?: X; height?: X; flare?: X; curl?: X } = {}): Form => surface(`let rr=${x(o.r ?? 0.75)}*exp(-(1.-b)*${x(o.flare ?? 4)}); let y=(.5-b)*${x(o.height ?? 1.45)}; let bk=(1.-b)*(1.-b)*${x(o.curl ?? 0)}; pos=vec3f(rr*cos(TAU*a),y,rr*sin(TAU*a)); pos=vec3f(rot(pos.xy,bk),pos.z);`,
  { wire: [64, 60], fill: 0.3, ...o, lum: L(o, 0.28), closed: [true, false], label: 'horn' })
/** r = r0 + (R−r0)|2y−1|^p — rings and dashes, as if spun from light. `turn` twists the lines. */
export const hourglass = (o: S & { R?: X; r0?: X; p?: X; height?: X; turn?: X } = {}): Form => surface(`let y=2.*b-1.; let rr=${x(o.r0 ?? 0.05)}+(${x(o.R ?? 0.62)}-${x(o.r0 ?? 0.05)})*pow(abs(y),${x(o.p ?? 1.68)}); let an=TAU*(a+${x(o.turn ?? 0.35)}*y); pos=vec3f(rr*cos(an),y*${x(o.height ?? 1.45)}*.5,rr*sin(an));`,
  { wire: [90, 44], fill: 0.2, ...o, lum: L(o, 0.4), closed: [true, false], label: 'hourglass' })
/** Straight or waisted tube of rings, `waist` 1 = cylinder. */
export const tube = (o: S & { r?: X; height?: X; waist?: X } = {}): Form => surface(`let y=2.*b-1.; let rr=${x(o.r ?? 0.42)}*mix(${x(o.waist ?? 1)},1.,y*y); pos=vec3f(rr*cos(TAU*a),y*${x(o.height ?? 1.45)}*.5,rr*sin(TAU*a));`, { wire: [48, 60], fill: 0.3, ...o, lum: L(o, 0.4), closed: [true, false], label: 'tube' })
/** Möbius band; `twists` half-turns. */
export const mobius = (o: S & { R?: X; width?: X; twists?: X } = {}): Form => surface(`let A=TAU*a; let t=(b-.5)*${x(o.width ?? 0.62)}; let hf=A*.5*${x(o.twists ?? 1)}; pos=vec3f((${x(o.R ?? 0.62)}+t*cos(hf))*cos(A),t*sin(hf),(${x(o.R ?? 0.62)}+t*cos(hf))*sin(A));`,
  { wire: [150, 17], fill: 0.35, ...o, lum: L(o, 0.4), closed: [true, false], label: 'mobius' })
/** Klein bottle (`kind` 'bottle') or its figure-8 immersion ('eight'). */
export const klein = (o: S & { kind?: 'bottle' | 'eight'; r?: X } = {}): Form => surface(o.kind === 'eight'
  ? `let A=TAU*a; let B=TAU*b; let k=.62+.24*(cos(A*.5)*sin(B)-sin(A*.5)*sin(2.*B)); pos=${x(o.r ?? 1)}*vec3f(k*cos(A),.3*(sin(A*.5)*sin(B)+cos(A*.5)*sin(2.*B)),k*sin(A));`
  : `let U=PI*a; let V=TAU*b; let c=cos(U); let s1=sin(U); let cv=cos(V); let c2=c*c; let c4=c2*c2; let c6=c4*c2;
  let kx=-(2./15.)*c*(3.*cv-30.*s1+90.*c4*s1-60.*c6*s1+5.*c*cv*s1); let ky=-(1./15.)*s1*(3.*cv-3.*c2*cv-48.*c4*cv+48.*c6*cv-60.*s1+5.*c*cv*s1-5.*c2*c*cv*s1-80.*c4*c*cv*s1+80.*c6*c*cv*s1); let kz=(2./15.)*(3.+5.*c*s1)*sin(V);
  pos=${x(o.r ?? 1)}*.4*vec3f(kx,ky-2.05,kz);`, { wire: [110, 40], fill: 0.4, ...o, lum: L(o, 0.4), closed: [false, true], label: 'klein' })
/** Boy's surface (Bryant–Kusner): the projective plane immersed in space. */
export const boy = (o: S & { r?: X } = {}): Form => surface(`let z1=max(b,1e-3)*cs(TAU*a); let z2=cmul(z1,z1); let z3=cmul(z2,z1); let z4=cmul(z2,z2); let z6=cmul(z3,z3); let dn=z6+2.2360679775*z3-vec2f(1.,0.);
  let g1=-1.5*cdiv(cmul(z1,vec2f(1.,0.)-z4),dn).y; let g2=-1.5*cdiv(cmul(z1,vec2f(1.,0.)+z4),dn).x; let g3=cdiv(vec2f(1.,0.)+z6,dn).y-.5; let gg=vec3f(g1,g2,g3); pos=gg/dot(gg,gg)*.62*${x(o.r ?? 1)}+vec3f(0.,0.,.62*${x(o.r ?? 1)}); pos=vec3f(pos.x,pos.z,pos.y);`,
  { wire: [96, 32], fill: 0.45, ...o, lum: L(o, 0.4), closed: [true, false], label: 'boy' })
/** Triply periodic minimal surfaces, sampled by projection: 'gyroid' | 'schwarz' | 'diamond'. Clipped to a ball (or `box`). `level` thickens one side. */
export const gyroid = (o: Base & { kind?: 'gyroid' | 'schwarz' | 'diamond'; freq?: X; r?: X; level?: X; box?: boolean; speed?: X } = {}): Form => {
  const F = { gyroid: 'dot(sin(p),cos(p.yzx))', schwarz: '(cos(p.x)+cos(p.y)+cos(p.z))', diamond: '(sin(p.x)*sin(p.y)*sin(p.z)+sin(p.x)*cos(p.y)*cos(p.z)+cos(p.x)*sin(p.y)*cos(p.z)+cos(p.x)*cos(p.y)*sin(p.z))' }[o.kind ?? 'gyroid'], fn = `tpms${(o.kind ?? 'gyroid')}`
  return lib(`let R=${x(o.r ?? 0.85)}; let fq=${x(o.freq ?? 7)}; let ph=vec3f(T*${x(o.speed ?? 0.15)}); var p0=${o.box ? '(fract(vec3f(q,u.x))*2.-1.)*R*.75' : 'inBall(vec3f(q,u.x))*R'}; let p1=p0; let e=vec2f(.01,0.);
  for(var j=0;j<4;j++){ let c=p0*fq+ph; let d=${fn}(c)-${x(o.level ?? 0)}; let g0=vec3f(${fn}(c+e.xyy)-${fn}(c-e.xyy),${fn}(c+e.yxy)-${fn}(c-e.yxy),${fn}(c+e.yyx)-${fn}(c-e.yyx))/(.02); p0-=g0*d/max(dot(g0,g0),.15)/fq; }
  pos=p0; w=${L(o, 0.55)}*step(${o.box ? 'max(abs(p0.x),max(abs(p0.y),abs(p0.z))),R*.75' : 'length(p0),R'})*step(length(p0-p1)*fq,1.6);`, { n: o.n ?? 2.5e6, fns: `fn ${fn}(p:vec3f)->f32{ return ${F}; }`, label: 'gyroid' })
}
/** Wire plane (xz by default, `up:'z'` = facing the camera). `y` is a WGSL height expression of px, pz (world coords) and T. */
export const gridPlane = (o: S & { size?: X; y?: X; up?: 'y' | 'z'; at?: X; fade?: X } = {}): Form => surface(`let px=(a-.5)*2.*${x(o.size ?? 1.6)}; let pz=(b-.5)*2.*${x(o.size ?? 1.6)}; let hy=${x(o.y ?? '0.')}; pos=${o.up === 'z' ? 'vec3f(px,pz,hy)' : `vec3f(px,hy+${x(o.at ?? 0)},pz)`}; w=1.-${x(o.fade ?? 1)}*ss(.35,1.,length(vec2f(px,pz))/${x(o.size ?? 1.6)});`,
  { wire: [49, 49], fill: 0, ...o, lum: L(o, 0.35), closed: [false, false], label: 'gridPlane' })
/** A filled sheet of evenly spread samples: the blank canvas for warps. */
export const plane = (o: Base & { size?: X; up?: 'y' | 'z' } = {}): Form => lib(`let c=(q-.5)*2.*${x(o.size ?? 1)}; pos=${o.up === 'y' ? 'vec3f(c.x,0.,c.y)' : 'vec3f(c,0.)'}; w=${L(o, 0.25)};`, { n: o.n ?? 2e6, label: 'plane' })
/** Edges of a box; `nest` smaller copies inside, each turned by `turn` radians (a hypercube-like shadow). */
export const box = (o: Base & { size?: X; nest?: number; ratio?: X; turn?: X; thick?: X; corners?: boolean } = {}): Form => lib(`
  let N=${o.nest ?? 3}u; let ke=i%(12u*N); let kn=ke/12u; let e=ke%12u; let ax=e/4u; let c=vec2f(f32(e&1u),f32((e>>1u)&1u))*2.-1.; let t=q.x*2.-1.; let sz=${x(o.size ?? 0.62)}*pow(${x(o.ratio ?? 0.62)},f32(kn));
  var b0=vec3f(t,c); if(ax==1u){b0=vec3f(c.x,t,c.y);} if(ax==2u){b0=vec3f(c,t);}
  ${o.corners === false ? '' : `if(N>1u&&u.w<.3){ let kc=u32(u.x*8.); let c8=vec3f(f32(kc&1u),f32((kc>>1u)&1u),f32(kc>>2u))*2.-1.; let k2=i%(N-1u); let s0=${x(o.size ?? 0.62)}*pow(${x(o.ratio ?? 0.62)},f32(k2)); let tn0=f32(k2)*${x(o.turn ?? 0.35)}; pos=mix(rotX(rotY(c8*s0,tn0),tn0*.7),rotX(rotY(c8*s0*${x(o.ratio ?? 0.62)},tn0+${x(o.turn ?? 0.35)}),(tn0+${x(o.turn ?? 0.35)})*.7),q.y); w=.5; }else`} { let tn=f32(kn)*${x(o.turn ?? 0.35)}; pos=rotX(rotY(b0*sz,tn),tn*.7); }
  pos+=gauss3(h4(i,5u))*${x(o.thick ?? 0.0015)}; w*=${L(o, 0.08)};`, { n: o.n ?? 1e6, label: 'box' })
/** Receding frames (v10): `count` rectangles streaming towards the camera, dimming as 1/z². */
export const tunnel = (o: Base & { count?: number; width?: X; height?: X; spacing?: X; speed?: X; twist?: X; sides?: number; near?: X } = {}): Form => lib(`
  let N=${o.count ?? 28}u; let k=i%N; let ph=fract(T*${x(o.speed ?? 0.8)}/${x(o.spacing ?? 0.5)}); let dz=(f32(k)+ph)*${x(o.spacing ?? 0.5)}; let z=${x(o.near ?? 2.6)}-(f32(N)*${x(o.spacing ?? 0.5)}-dz); let hw=vec2f(${x(o.width ?? 0.9)},${x(o.height ?? 1.5)});
  ${o.sides ? `let sd=floor(q.x*${o.sides}.); let cA=cs(TAU*(sd+.5)/${o.sides}.); let cB=cs(TAU*(sd+1.5)/${o.sides}.); var c=mix(cA,cB,fract(q.x*${o.sides}.))*hw;`
    : 'let s=q.x*(hw.x+hw.y)*4.; var c=vec2f(0.); if(s<2.*hw.x){c=vec2f(s-hw.x,hw.y);}else if(s<2.*(hw.x+hw.y)){c=vec2f(hw.x,s-2.*hw.x-hw.y);}else if(s<4.*hw.x+2.*hw.y){c=vec2f(s-2.*(hw.x+hw.y)-hw.x,-hw.y);}else{c=vec2f(-hw.x,s-4.*hw.x-3.*hw.y);}'}
  c=rot(c,${x(o.twist ?? 0)}*z); pos=vec3f(c,z); let far=(${x(o.near ?? 2.6)}-z); w=${L(o, 0.3)}*exp(-far*.12)*ss(0.,.12,dz/(f32(N)*${x(o.spacing ?? 0.5)}))*ss(0.,.3,far)*(.35+h1(u32(q.x*900.)+k*977u)*1.3);`, { n: o.n ?? 1.2e6, label: 'tunnel' })
/** Fermat spiral of `count` seeds at the golden angle, on a dome of height `dome`. Each seed is a small petal-ring of radius `seed`; `grow` 0..1 opens it. */
export const phyllotaxis = (o: Base & { count?: number; r?: X; dome?: X; seed?: X; angle?: X; grow?: X; ring?: X } = {}): Form => lib(`
  let N=${o.count ?? 900}u; let k=f32(i%N)+.5; let kn=k/f32(N); let gr=${x(o.grow ?? 1)}; let an=k*${x(o.angle ?? 2.39996323)}; let rr=${x(o.r ?? 0.88)}*sqrt(kn)*gr; let sd=${x(o.seed ?? 0.021)}*(.35+.9*sqrt(kn));
  let H=${x(o.dome ?? 0.4)}; let c=vec3f(rr*cs(an),H*(1.-kn)*(1.+.0*gr)-H*.5); let nn=normalize(vec3f(cs(an)*rr*H*2.2,1.)); let B=basis(nn); let e=B*vec3f(${x(o.ring ?? 1)}*0.+mix(sqrt(u.x),1.,step(u.y,${x(o.ring ?? 0.75)}))*cs(TAU*u.z),0.); pos=c+e*sd; w=${L(o, 0.22)};`, { n: o.n ?? 1.5e6, label: 'phyllotaxis' })
