// Sound solids: every audio sample is a point — x=L[n], y=R[n], and time is the third dimension.
import type { Form } from '../form.ts'
import { mk, x, UTIL, type X, type Base } from './util.ts'
import { src } from '../gpu.ts'

export interface AudioFormOpts extends Base {
  /**
   * tail: the last `window` seconds stream away from the head at the origin (along -z: turn the camera to see the solid; face-on it is the phase figure).
   * ring / knot / spiral: the whole range bent around a circle, a trefoil, a widening spiral. stack: the whole range as a vertical solid, newest at the bottom.
   */ mode?: 'tail' | 'stack' | 'ring' | 'knot' | 'spiral'
  /** tail: seconds of sound visible. Default 1.6 */ window?: X
  /** other modes: seconds [from, to] of the track. Default the whole scene */ range?: [X, X]
  /** other modes: draw only what has been heard (up to T). Default true */ reveal?: boolean
  /** amplitude → world units. Default 1.1 (tail), .42 (stack), .3 (others) */ amp?: X
  /** tail: world units per second of depth. Default 1.6 */ depth?: X
  /** seconds for the radius to open from the point at the head; 0 = none. Default .22 */ ease?: X
  /** tail: exponent of the fade with age. Default 1.4 */ fade?: X
  /** radians per second of age: wrings the solid */ spin?: X
  /** points between consecutive samples: 1 = the samples themselves (dotted/wire), 8+ = continuous line */ interp?: number
  /** radius of ring / knot / spiral, or half height of the stack */ r?: X
  /** light carried by fast (bright) sound relative to steady tones, 0..1 : dims strokes by their length like a real beam */ beam?: X
  /** WGSL run per sample: rewrite z (vec2f: L,R), with age (s), ts (sample time, s), sn (f32 sample index) in scope */ body?: string
}
/** The track as a solid of light. n is rounded to whole passes over the samples, so the dot lattice stays perfectly regular. */
export function audio(o: AudioFormOpts = {}): Form {
  const mode = o.mode ?? 'tail', sub = Math.max(1, Math.round(o.interp ?? 1)), tail = mode === 'tail', n = o.n ?? (tail ? 1.5e6 : 2.5e6)
  const R = x(o.r ?? (mode === 'stack' ? 0.85 : mode === 'knot' ? 0.86 : 0.66)), amp = x(o.amp ?? (tail ? 1.1 : mode === 'stack' ? 0.8 : 0.36)), [t0, t1] = o.range ?? [0, 'G.time.w']
  const place: Record<string, string> = {
    tail: `pos=vec3f(z,-age*${x(o.depth ?? 1.6)});`,
    stack: `pos=vec3f(z.x,${R}*(1.-2.*k),z.y);`,
    ring: `let an=TAU*k; let dr=vec3f(sin(an),cos(an),0.); pos=dr*(${R}+z.x)+vec3f(0.,0.,z.y);`,
    spiral: `let an=TAU*k*3.; let rr=${R}*(.18+1.05*k); pos=vec3f(cos(an),0.,sin(an))*(rr+z.x*(.3+.9*k))+vec3f(0.,z.y*(.3+.9*k),0.);`,
    knot: `let c0=sndKnot(k)*${R}; let tg=normalize(sndKnot(k+.001)-sndKnot(k-.001)); pos=c0+frameAt(c0,tg)*vec3f(z,0.);`,
  }
  return mk({ n }, g => {
    g.fns(UTIL, 'util'); g.fns('fn sndKnot(k:f32)->vec3f{ let a=TAU*k; return vec3f(sin(a)+2.*sin(2.*a),cos(a)-2.*cos(2.*a),-sin(3.*a)*1.3)/3.; }', 'knot')
    const name = g.id('audio')
    g.code += `fn ${name}(I:In)->Pt{ let i=I.i; let n=I.n; let u=I.u; let f=I.f; let h=I.h; let v=I.v; let q=I.q; let sr=G.aud.x; let t0=${tail ? '0.' : x(t0)}; let t1=${tail ? '0.' : `max(t0+.01,${x(t1)})`};
  let len=${tail ? `min(${x(o.window ?? 1.6)},T+${x(o.ease ?? 0.22)})` : o.reveal === false ? 't1-t0' : 'clamp(T,t0+.005,t1)-t0'}; let N=max(2u,u32(len*sr)*${sub}u); let j=select(i%N,min(u32(f*f32(N)),N-1u),n<N); let m=i32(j/${sub}u); let fr=f32(j%${sub}u)/${sub}.;
  let hd=${tail ? 'i32(floor(T*sr))' : 'i32(floor((t0+len)*sr))'}; let i0=hd-m; let sn=f32(i0)-fr; let ts=f32(i0)/sr-fr/sr; let age=max(0.,${tail ? 'T' : '(t0+len)'}-ts); let k=(ts-t0)/max(.01,t1-t0);
  let a0=smp(i0); let a1=smp(i0-1); var z=mix(a0,a1,fr); let ez=${x(o.ease ?? 0.22)}; z*=${amp}*(1.-exp(-pow(age/max(ez*.6,1e-4),1.5))); let sp=${x(o.spin ?? 0)}; if(sp!=0.){ z=rot(z,sp*age); }
  var pos=vec3f(0.); var w=${x(o.lum ?? 1)}*${tail ? `.2*${x(o.window ?? 1.6)}` : '.2'}*mix(1.,.06/(.02+distance(a0,a1)),${x(o.beam ?? 0)}); var col=vec3f(1.); var size=0.;
  ${tail ? `w*=pow(max(0.,1.-age/${x(o.window ?? 1.6)}),${x(o.fade ?? 1.4)});` : ''}${o.body ? src(`${g.label}.audio`, o.body) : ''}
  ${place[mode]} return Pt(pos,w*step(0.,age),col,size); }\n`
    return name
  })
}
