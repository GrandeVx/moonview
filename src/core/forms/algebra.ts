// The algebra of forms: everything here takes forms and returns forms.
import { warp, type Form } from '../form.ts'
import { src } from '../gpu.ts'
import { kid, part, mk, x, v3, UTIL, type X, type V3 } from './util.ts'

const HEAD = 'let i=I.i; let n=I.n; let id=I.id; let strands=I.strands; let f=I.f; let v=I.v; let q=I.q; let u=I.u; let h=I.h;'
const maxN = (fs: Form[]) => { const ns = fs.map(f => f.n ?? 2e6); return ns.length ? Math.max(...ns) : undefined }

export type MorphMode = 'lerp' | 'swirl' | 'collapse' | 'explode' | 'flow' | 'diffuse' | 'spring' | 'peel' | 'orbit' | 'magnet'
export interface MorphOpts {
  /** WGSL expression running 0 → forms.length-1 along the list. Default 'P.k' */ k?: X
  /** how samples travel, or a WGSL body with a, b (Pt), k, u, h, f, v in scope, writing pos (and w, col, size). Default 'flow' */ mode?: MorphMode | (string & {})
  /** 0 = all together … 1 = one after the other, in the order given by `by` */ stagger?: X
  /** WGSL 0..1 ordering: 'f', 'u.x', 'a.pos.y*.5+.5', 'length(a.pos)' … Default: patches of noise (peel: around the form) */ by?: string
  /** per-sample easing, a WGSL expression of k. Default: smoothstep when staggered, else linear (ease P.k instead) */ ease?: string
  /** strength of the detour (mode dependent, 1 = default) */ amount?: X
  /** swirl / collapse axis. Default y */ axis?: V3
  /** whole turns made while travelling (swirl, orbit) */ turns?: number
  /** spatial frequency of 'flow' */ freq?: X
  /** 'collapse' through a 'point' or a 'line' along axis */ to?: 'point' | 'line'
  fns?: string
}
const MORPH_FNS = /* wgsl */ `
fn mfSlerp(a:vec3f,b:vec3f,k:f32,turns:f32)->vec3f{ let la=length(a); let lb=length(b); if(la<1e-4||lb<1e-4){return mix(a,b,k);}
  let da=a/la; let db=b/lb; let c=clamp(dot(da,db),-1.,1.); var ax=cross(da,db); if(dot(ax,ax)<1e-8){ ax=basis(da)[0]; }
  let e=rotAxis(da,normalize(ax),(acos(c)+TAU*turns)*k); return mix(e,db,ss(.97,1.,k))*mix(la,lb,k); }
fn mfSwirl(a:vec3f,b:vec3f,k:f32,ax:vec3f,turns:f32,amt:f32)->vec3f{ let M=basis(ax); let p=transpose(M)*a; let r=transpose(M)*b;
  let ra=length(p.xy); let rb=length(r.xy); let t0=atan2(p.y,p.x); var d=atan2(r.y,r.x)-t0; d-=TAU*round(d/TAU);
  let env=sin(PI*k); let rr=mix(ra,rb,k)*(1.+.3*amt*env)+.05*amt*env; return M*vec3f(rr*cs(t0+(d+TAU*turns)*k),mix(p.z,r.z,k)); }
`
function morphBody(o: MorphOpts): string {
  const A = x(o.amount ?? 1), ax = `normalize(${v3(o.axis ?? [0, 1, 0])})`
  switch (o.mode ?? 'flow') {
    case 'lerp': return ''
    case 'swirl': return `pos=mfSwirl(a.pos,b.pos,k,${ax},${x(o.turns ?? 1)},${A});`
    case 'collapse': return `let kk=abs(2.*k-1.); let sc=1.-pow(1.-kk,2.6); let aa=select(b.pos,a.pos,k<.5); let axx=${ax}; let al=dot(aa,axx); let sd=aa-axx*al;
  pos=rotAxis(sd*sc,axx,(1.-sc)*2.4*sign(k-.5)*${A})+axx*al*${o.to === 'line' ? '(1.+(1.-sc)*1.2)' : 'sc'}+gauss3(u)*.008*(1.-sc);`
    case 'explode': return `let env=sin(PI*pow(k,.62)); let mid=mix(a.pos,b.pos,.5); let dir=normalize(normalize(mid+1e-4)+.9*(u.xyz-.5)*2.); pos+=dir*env*${A}*(.15+1.1*u.w*u.w*u.w+.35*noise(mid*3.));`
    case 'flow': return `let env=sin(PI*k); if(env>1e-4){ var p=pos; for(var j=0;j<3;j++){ p+=curl(p*${x(o.freq ?? 1.1)}+vec3f(0.,k*.6,f32(j)*.13))*env*.16*${A}; } pos=p; }`
    case 'diffuse': return `let sg=pow(sin(PI*k),1.5); let al=sqrt(max(0.,1.-sg*sg)); pos=al*select(b.pos,a.pos,k<.5)+sg*.36*${A}*gauss3(u);`
    case 'spring': return `let sp=1.-exp(-4.5*k)*cos(k*(9.+9.*u.x*${A}))*(1.-k*k); pos=mix(a.pos,b.pos,sp);`
    case 'peel': return `let env=sin(PI*k); let nr=normalize(a.pos+vec3f(1e-4)); let m=mix(a.pos,b.pos,k); pos=rotAxis(m,vec3f(0.,1.,0.),env*.7*${A})+nr*env*env*(.3+.25*noise(a.pos*4.))*${A}+vec3f(0.,.25*env*${A},0.);`
    case 'orbit': return `pos=mfSlerp(a.pos,b.pos,k,${x(o.turns ?? 1)})*(1.+.35*${A}*sin(PI*k));`
    case 'magnet': return `let d=b.pos-a.pos; let L=length(d)+1e-5; let td=d/L; let mid=(a.pos+b.pos)*.5+(u.xyz-.5)*.02; var nn=mid-td*dot(mid,td); nn=select(basis(td)[0],normalize(nn),dot(nn,nn)>1e-8);
  let th=PI*k; pos=a.pos+td*L*(.5-.5*cos(th))+(nn*pow(sin(th),2.)+vec3f(0.,1.,0.)*sin(2.*th)*.35)*(.25+.75*L)*.62*${A};`
    default: return src('morph', o.mode!)
  }
}
/**
 * One form becoming another, and another. `morph([A,B,C],{k:'P.k', mode:'swirl', stagger:.5, by:'u.x'})`.
 * Exact at whole k; only the forms involved at that instant are evaluated. Every child keeps its own strand structure.
 */
export function morph(list: Form[], o: MorphOpts = {}): Form {
  if (list.length < 2) throw new Error('morph needs at least two forms')
  const st = o.stagger ?? (o.mode === 'peel' ? 0.75 : 0), staggered = st !== 0, by = o.by ?? (o.mode === 'peel' ? '.5+atan2(a.pos.y+a.pos.z*.6,a.pos.x)/TAU+.03*noise(a.pos*5.)' : '.5+.95*noise(a.pos*2.3)+.12*(u.x-.5)')
  return mk({ n: maxN(list) }, g => {
    const ks = list.map(f => kid(g, f)); g.fns(MORPH_FNS, 'morph'); g.fns(o.fns)
    const pick = g.id('pick'), name = g.id('morph'), N = list.length
    g.code += `fn ${pick}(j:u32,I:In)->Pt{ switch(j){ ${ks.slice(0, -1).map((k, j) => `case ${j}u:{return ${k}(I);}`).join(' ')} default:{return ${ks[N - 1]}(I);} } }
fn ${name}(I:In)->Pt{ ${HEAD} let kg=clamp(${x(o.k ?? 'P.k')},0.,${N - 1}.); let sg0=min(u32(kg),${N - 2}u); var k=kg-f32(sg0);
  if(k>=1.){return ${pick}(sg0+1u,I);} let a=${pick}(sg0,I); if(k<=0.){return a;}
  ${staggered ? `{ let sx=clamp(${x(st)},0.,1.)*.92; k=sat((k-clamp(f32(${by}),0.,1.)*sx)/(1.-sx)); if(k<=0.){return a;} }` : ''}
  ${o.ease || staggered ? `k=${o.ease ?? 'k*k*(3.-2.*k)'};` : ''}
  let b=${pick}(sg0+1u,I); if(k>=1.){return b;}
  var pos=mix(a.pos,b.pos,k); var w=mix(a.w,b.w,k); var col=mix(a.col,b.col,k); var size=mix(a.size,b.size,k);
  ${morphBody(o)}
  return Pt(pos,w,col,size); }\n`
    return name
  })
}

/** `count` copies sharing the samples, each as bright as the original alone. The body moves each: `k` (index, f32), `kn` (0..1), pos, w, col, size — and `kh`, 4 randoms per copy. */
export function repeat(base: Form, count: number, body = '', o: { fns?: string } = {}): Form {
  return mk({ n: base.n }, g => {
    const p = part(g, base), name = g.id('repeat'); g.fns(o.fns)
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} let pr=max(1u,n/${count}u); let ki=(i/pr)%${count}u; let k=f32(ki); let kn=k/${Math.max(1, count - 1)}.; let kh=h4(ki,90210u); let o=${p}(I,i%pr,pr);
  var pos=o.pos; var w=o.w*${count}.; var col=o.col; var size=o.size;${src(`${g.label}.repeat`, body)}return Pt(pos,w,col,size); }\n`
    return name
  })
}
/** Several forms in one layer. Each keeps the brightness it has alone; `weights` only share out the samples (default: by each form's own n). Useful as an end of morph(). */
export function union(list: Form[], weights?: number[]): Form {
  const w = weights ?? list.map(f => f.n ?? 2e6), tot = w.reduce((a, b) => a + b, 0)
  if (w.length !== list.length || !(tot > 0)) throw new Error('union: one positive weight per form')
  return mk({ n: Math.min(8e6, list.reduce((a, f) => a + (f.n ?? 2e6), 0)) }, g => {
    const ps = list.map(f => part(g, f)), name = g.id('union'); let c = 0, code = ''
    ps.forEach((p, j) => { const a = c; c += w[j] / tot; code += `{ let e=${j === ps.length - 1 ? 'n' : `u32(f32(n)*${x(c)})`}; let s=u32(f32(n)*${x(a)}); if(i<e){ var o=${p}(I,i-s,e-s); o.w*=f32(n)/f32(max(1u,e-s)); return o; } }\n` })
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} ${code} return Pt(vec3f(0.),0.,vec3f(0.),0.); }\n`
    return name
  })
}
/** Mirror across the plane normal to 'x' | 'y' | 'z', or an n-fold kaleidoscope around z (`flip` alternates handedness; `axis` changes the axis). */
export function symmetry(base: Form, how: 'x' | 'y' | 'z' | number = 'x', o: { flip?: boolean; axis?: V3 } = {}): Form {
  if (typeof how === 'number') return repeat(base, how, `${o.flip ? 'if((u32(k)&1u)==1u){pos.y=-pos.y;}' : ''} pos=rotAxis(pos,normalize(${v3(o.axis ?? [0, 0, 1])}),TAU*k/${how}.);`)
  return repeat(base, 2, `if(k>.5){pos.${how}=-pos.${how};}`)
}
/** The form plus its image in a wet floor at height `y`. `rough` breaks the image up with distance, `stretch` smears it vertically. */
export function reflection(base: Form, o: { y?: X; amount?: X; rough?: X; stretch?: X; ripple?: X } = {}): Form {
  return mk({ n: base.n }, g => {
    const p = part(g, base), name = g.id('refl')
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} let hf=max(1u,n/2u); var o=${p}(I,i%hf,hf); o.w*=2.; if(i<hf){return o;}
  let y0=${x(o.y ?? -0.8)}; let d=o.pos.y-y0; if(d<0.){o.w=0.; return o;} let r=${x(o.rough ?? 0.12)}; let gs=gauss3(h4(i,4242u));
  let rp=${x(o.ripple ?? 0.05)}*noise(vec3f(o.pos.x*2.,d*9.,o.pos.z*4.+T*.6));
  o.pos=vec3f(o.pos.x+rp*d+gs.x*r*d*.35,y0-d*(1.+${x(o.stretch ?? 0.5)}*abs(gs.y)*.6),o.pos.z+gs.z*r*d);
  o.w*=${x(o.amount ?? 0.4)}*exp(-d*1.1)*(.35+1.3*ss(-.25,.35,noise(vec3f(o.pos.x*7.,o.pos.y*2.5,o.pos.z*7.)))); return o; }\n`
    return name
  })
}
/**
 * Evaluate a form at another time: the expression may use T, f, v, u, h, i. Only T changes: P.* stay at "now"
 * (params are JS signals), so write motion you want to echo in terms of T, not P.
 */
export function atTime(base: Form, t: string): Form {
  return mk({ n: base.n, strands: base.strands, jitter: base.jitter }, g => {
    const b = g.form(base), name = g.id('at')
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} let T0=T; T=f32(${t}); let o=${b}(I); T=T0; return o; }\n`
    return name
  })
}
/** Echoes back in time over `len` seconds (see atTime: only T goes back). `count` 0 = continuous smear. The body sees `a` = age 0..1. */
export function trail(base: Form, o: { len?: X; count?: number; body?: string } = {}): Form {
  const c = o.count ?? 0
  return mk({ n: base.n }, g => {
    const p = part(g, base), name = g.id('trail')
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} ${c ? `let pr=max(1u,n/${c}u); let a=f32((i/pr)%${c}u)/${c}.;` : 'let a=h1(i^0x5bd1e995u);'} let T0=T; T=T-a*${x(o.len ?? 1)}; let o=${c ? `${p}(I,i%pr,pr)` : `${p}(I,i,n)`}; T=T0;
  var pos=o.pos; var w=o.w*3.*(1.-a)*(1.-a); var col=o.col; var size=o.size;${src(`${g.label}.trail`, o.body ?? '')}return Pt(pos,w,col,size); }\n`
    return name
  })
}

const AX = { x: 'vec3f(1.,0.,0.)', y: 'vec3f(0.,1.,0.)', z: 'vec3f(0.,0.,1.)' } as const
type Axis = keyof typeof AX
/** Wring around an axis: `amount` radians per world unit. */
export const twist = (f: Form, amount: X = 2, axis: Axis = 'y') => warp(f, `pos=rotAxis(pos,${AX[axis]},pos.${axis}*${x(amount)});`)
/** Bend the vertical axis into an arc of `amount` radians per world unit. */
export const bend = (f: Form, amount: X = 0.8) => warp(f, `let bk=${x(amount)}; if(abs(bk)>1e-4){ let an=pos.y*bk; let R=1./bk; pos=vec3f(R-(R-pos.x)*cos(an),(R-pos.x)*sin(an),pos.z); }`)
/** Uniform or per-axis scale. Light scales with the area, so a small copy is as bright per pixel as a large one. */
export const scale = (f: Form, s: V3) => warp(f, `{ let sv=${v3(s)}; pos*=sv; w*=pow(abs(sv.x*sv.y*sv.z),2./3.); }`)
/** Rotate by euler angles [x,y,z] (applied x, then y, then z), or a single angle around `axis`. */
export const rotate = (f: Form, a: V3, axis?: V3 | 'x' | 'y' | 'z') => warp(f, axis ? `pos=rotAxis(pos,normalize(${v3(typeof axis === 'string' && AXES[axis] || axis as V3)}),${x(a as X)});` : `{ let ra=${Array.isArray(a) ? v3(a) : `vec3f(0.,${x(a)},0.)`}; pos=rotZ(rotY(rotX(pos,ra.x),ra.y),ra.z); }`)
const AXES: Record<string, V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
export const translate = (f: Form, d: V3) => warp(f, `pos+=${v3(d)};`)
/** Displace by flowing noise. kind 'curl' (smoke, default) · 'noise' (lumpy) · 'ridge' (folds along the radius). */
export const noiseWarp = (f: Form, amount: X = 0.2, o: { freq?: X; speed?: X; kind?: 'curl' | 'noise' | 'ridge' } = {}) => {
  const p = `pos*${x(o.freq ?? 1.4)}+vec3f(0.,0.,T*${x(o.speed ?? 0.2)})`
  return warp(f, o.kind === 'ridge' ? `pos*=1.+${x(amount)}*(ridged(${p},3)-.45)*2.;` : `pos+=${x(amount)}*${o.kind === 'noise' ? `noise3(${p})` : `.6*curl(${p})`};`)
}
/** Break into Voronoi shards that drift apart and tumble: amount 0 = intact. */
export const shatter = (f: Form, amount: X = 0.4, o: { cells?: X; spin?: X } = {}) => warp(f, `
  let am=${x(amount)}; if(am>1e-4){ let cl=${x(o.cells ?? 3.5)}; let sd=shardOf(pos*cl); let ce=sd.xyz/cl; let rh=h4(bitcast<u32>(sd.w),99u);
  let ax=normalize(rh.xyz-.5); pos=ce*(1.+am*(1.+rh.w))+rotAxis(pos-ce,ax,am*${x(o.spin ?? 1.5)}*(rh.y*2.-.4))+ax*am*.12; }`, { fns: SHARD })
const SHARD = `
/** nearest Voronoi seed (xyz) and its hash */
fn shardOf(p:vec3f)->vec4f{ let c=floor(p); var d=9.; var r=vec4f(0.); for(var a=-1;a<2;a++){for(var b=-1;b<2;b++){for(var e=-1;e<2;e++){ let g=c+vec3f(f32(a),f32(b),f32(e)); let hh=pcg4(vec4u(bitcast<vec3u>(vec3i(g)),5u)); let s=g+vec3f(hh.xyz)*2.3283064365e-10; let l=length(s-p); if(l<d){d=l; r=vec4f(s,bitcast<f32>((hh.w>>9u)|0x3f800000u));} }}} return r; }`
/** Cut into `count` slabs along an axis, separate them by `gap`, slide each sideways by `shift` (alternating noise) and turn it by `turn` radians per slab. */
export const slice = (f: Form, o: { count?: X; axis?: Axis; gap?: X; shift?: X; turn?: X } = {}) => {
  const A = o.axis ?? 'y'
  return warp(f, `{ let sn=${x(o.count ?? 12)}; let sl=floor(pos.${A}*sn*.5); let sh=h4(bitcast<u32>(i32(sl)),7u); pos.${A}+=(sl+.5)*2./sn*${x(o.gap ?? 0.3)};
  pos=rotAxis(pos,${AX[A]},sl*${x(o.turn ?? 0)})+basis(${AX[A]})*vec3f((sh.xy-.5)*2.*${x(o.shift ?? 0.12)},0.); }`)
}

export interface AlongOpts {
  /** cross-section size multiplier; may use `s` (0..1 along the curve). Default 1 */ r?: X
  /** draw whole sections at this many stations; 0 = fibres running lengthwise. Default 300 */ rings?: number
  /** lengthwise fibres when rings is 0 */ strands?: number
  /** whole turns of the section along the curve */ twist?: X
  n?: number
}
/** Sweep a cross-section (its xy plane) along the centre line of a curve form. The frame is stateless and minimises rotation on curves winding around the origin. */
export function along(curveF: Form, section: Form, o: AlongOpts = {}): Form {
  const rings = o.rings ?? 300
  return mk({ n: o.n ?? 2e6, strands: rings ? undefined : o.strands ?? 200 }, g => {
    const c = g.form(curveF), s = part(g, section), name = g.id('along')
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD}
  ${rings ? `let pr=max(1u,n/${rings}u); let s=(f32((i/pr)%${rings}u)+.5)/${rings}.; let o=${s}(I,i%pr,pr);` : `let s=v; let o=${s}(I,id,strands);`}
  let c0=${c}(curveIn(I,s)); let e=.0008; let t=normalize(${c}(curveIn(I,s+e)).pos-${c}(curveIn(I,s-e)).pos+vec3f(0.,0.,1e-9));
  let M=frameAt(c0.pos,t); let xy=rot(o.pos.xy*${x(o.r ?? 1)},TAU*${x(o.twist ?? 0)}*s);
  return Pt(c0.pos+M*vec3f(xy,o.pos.z),o.w,o.col,o.size); }\n`
    return name
  })
}
/** A tube skin around a curve form: rings plus lengthwise lines. `r` may use s (0..1). */
export function skin(curveF: Form, o: { r?: X; rings?: number; lines?: number; twist?: X; n?: number; lum?: X } = {}): Form {
  const R = o.rings ?? 220, S = o.lines ?? 24
  return sweep(curveF, `var a=q.x; var s=q.y; if(u.w>.3){ let tot=${R + S}u; let pr=max(1u,n/tot); let ln=(i/pr)%tot; let z=(f32(i%pr)+.5)/f32(pr); if(ln<${R}u){ s=f32(ln)/${R}.; a=z; } else { s=z; a=f32(ln-${R}u)/${S}.; } }`, `rot(cs(TAU*a),TAU*${x(o.twist ?? 0)}*s)*${x(o.r ?? 0.12)}`, x(o.lum ?? 0.6), o.n)
}
/** A flat band following a curve form, `width` wide, `twist` half-turns along the way. */
export function ribbon(curveF: Form, o: { width?: X; twist?: X; lines?: number; n?: number; lum?: X } = {}): Form {
  const L = o.lines ?? 40
  return sweep(curveF, `var a=q.x; var s=q.y; if(u.w>.35){ let pr=max(1u,n/${L}u); a=f32((i/pr)%${L}u)/${L - 1}.; s=(f32(i%pr)+.5)/f32(pr); }`, `rot(vec2f(0.,a-.5),PI*${x(o.twist ?? 2)}*s)*${x(o.width ?? 0.35)}`, x(o.lum ?? 0.5), o.n)
}
function sweep(curveF: Form, pick: string, xy: string, lum: string, n = 2e6): Form {
  return mk({ n }, g => {
    g.fns(UTIL, 'util'); const c = g.form(curveF), name = g.id('sweep')
    g.code += `fn ${name}(I:In)->Pt{ ${HEAD} ${pick} let c0=${c}(curveIn(I,s)).pos; let e=.0008; let t=normalize(${c}(curveIn(I,s+e)).pos-${c}(curveIn(I,s-e)).pos+vec3f(0.,0.,1e-9));
  return Pt(c0+frameAt(c0,t)*vec3f(${xy},0.),${lum},vec3f(1.),0.); }\n`
    return name
  })
}
