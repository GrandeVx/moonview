// A cathode tube drawn line by line: the beam swells where the picture is bright, leans where it is pushed, and the phosphor glows around it.
import type { Ctx } from '../engine.ts'
import type { PostDef, PostRT, RGB } from '../types.ts'
import { MoonError } from '../gpu.ts'
import { ev, type Sig } from '../signal.ts'
import { mk, Targets, type Fx } from './kit.ts'

/** phosphors: colour of the light at half power; the halo goes deeper, the core whiter */
export const PHOSPHORS: Record<string, RGB> = { blue: [0.10, 0.36, 1], cyan: [0.10, 0.85, 1], green: [0.16, 1, 0.34], amber: [1, 0.55, 0.06], red: [1, 0.12, 0.08], violet: [0.5, 0.2, 1], white: [0.78, 0.88, 1] }
export interface PhosphorOpts extends Fx {
  /** 'blue' 'cyan' 'green' 'amber' 'red' 'violet' 'white', or [r, g, b] (default 'blue') */ color?: string | Sig<RGB>
  /** distance between two lines, design px (default 8) */ size?: Sig
  /** how far the light pushes its line up, in lines: 0 straight, 3 the lines become a relief of the picture (default 1.5) */ wave?: Sig
  /** tones that become black and full light (default [.12, .85]); `contrast` S curve (default 1.2) */ levels?: Sig<[number, number]>; contrast?: Sig
  /** how much a place is compared with what is around it, 0..1: a pale sky keeps its clouds (default .5) */ local?: Sig
  /** thickness of the beam: 1 = bright lines nearly touch (default 1) */ beam?: Sig
  /** halo of the phosphor (default 1), its radius in design px (default 90) */ glow?: Sig; radius?: Sig
  /** dropouts and snow along the lines, 0..1 (default .2) */ noise?: Sig
  /** lines sliding sideways, design px (default 0): a few at a time, like a tape that lost its tracking */ tear?: Sig
  /** the glass: barrel and dark corners, 0..1 (default 0) */ curve?: Sig
  /** the beam runs up and down instead of across: lines like rain */ vertical?: boolean
  /** the picture upside down in tone: light becomes dark */ invert?: Sig
}
/** The picture on a monochrome CRT, made only of its scan lines: y′ = y − wave·I(x, y). Put it in the `post` of a layer to give a tube to that layer alone. */
export function phosphor(o: PhosphorOpts = {}): PostDef {
  const named = typeof o.color === 'string' ? PHOSPHORS[o.color] : undefined; if (typeof o.color === 'string' && !named) throw new MoonError(`phosphor: color ${Object.keys(PHOSPHORS).join(' ')} or [r, g, b]`)
  const color = named ?? (o.color as Sig<RGB>) ?? PHOSPHORS.blue
  return { kind: 'phosphor', space: o.space ?? 'display', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx), N = 6, size = (i: number): [number, number] => [ctx.W / 2 ** (i + 1), ctx.H / 2 ** (i + 1)]
    const GLASS = 'fn glass(xy:vec2f)->vec2f{ let p=xy/G.res.xy*2.-1.; return (p*(1.+o_curve*.16*p.yx*p.yx)*.5+.5)*G.res.xy; }'
    // x = light of the beam here, y = tone of the line it belongs to
    const soft = await mk(ctx, 'phosphor.soft', ['first'], ['t'], 'let e=1./vec2f(textureDimensions(t)); var s=0.; for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ let c=textureSampleLevel(t,LIN,uv01+e*1.4*vec2f(f32(i),f32(j)),0.); s+=select(c.r,_lum(c.rgb),o_first>.5)*f32((2-abs(i))*(2-abs(j))); } } return vec4f(s/16.,0.,0.,1.);')
    const lines = await mk(ctx, 'phosphor.lines', ['size', 'wave', 'local', 'lv:2', 'contrast', 'beam', 'noise', 'tear', 'curve', 'invert', 'vert'], ['t', 'soft'], /* wgsl */ `
  var g=glass(xy); if(o_vert>.5){ g=g.yx; } let h=max(o_size*px,2.); let j0=floor(g.y/h); let R=i32(ceil(abs(o_wave)))+1; var v=0.; var tone=0.; let fr=u32(G.misc.x);
  for(var j=-1;j<=R;j++){ let row=j0+f32(select(j,-j,o_wave<0.)); let yc=(row+.5)*h; let r=h4(u32(row+4000.),fr*31u+7u); let band=noise(vec3f(row*.05,T*1.7,3.)); let slide=o_tear*px*(pow(max(band,0.),2.)*5.*sign(noise(vec3f(row*.021,T*.9,9.)))+(r.x-.5)*.25);
    let x=g.x+slide; let L=beamAt(vec2f(x,yc),h); let d=(g.y-(yc-o_wave*h*L))/h; let dash=noise(vec3f(x/h*.33,row*7.13,f32(fr%997u)*3.1)); let n=mix(1.,sat(.72+1.5*dash),o_noise)*(1.-o_noise*.9*step(.985,r.y)); let w=(.13+.27*L)*o_beam; let i=exp(-d*d/(w*w))*(.03+.97*L)*n; tone=select(tone,L,i>v); v=max(v,i); }
  return vec4f(v,tone,0.,1.);`, { fns: `${GLASS}
fn beamAt(p0:vec2f,h:f32)->f32{ let p=select(p0,p0.yx,o_vert>.5); var s=vec3f(0.); for(var i=-1;i<=1;i++){ for(var k=-1;k<=1;k++){ s+=_at(t,p+vec2f(f32(i),f32(k))*h*.30).rgb; } } let q=p/G.res.xy; let inn=step(0.,min(min(q.x,1.-q.x),min(q.y,1.-q.y)));
  let g0=_lum(s/9.); let g1=clamp(g0+o_local*((g0-textureSampleLevel(soft,LIN,q,0.).r)*1.6-.12*g0),0.,1.); var l=clamp((mix(g1,1.-g1,o_invert)-o_lv.x)/max(o_lv.y-o_lv.x,.01),0.,1.); let c=l*l*(3.-2.*l); return clamp(mix(l,c,o_contrast),0.,1.)*inn; }` })
    const down = await mk(ctx, 'phosphor.down', ['k'], ['t'], 'let e=1./vec2f(textureDimensions(t)); var s=0.; for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ s+=textureSampleLevel(t,LIN,uv01+e*1.2*vec2f(f32(i),f32(j)),0.).r*f32((2-abs(i))*(2-abs(j))); } } return vec4f(s/16.*o_k,0.,0.,1.);')
    const TENT = 'fn tent(u:vec2f)->f32{ let e=1./vec2f(textureDimensions(up)); var s=0.; for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ s+=textureSampleLevel(up,LIN,u+e*vec2f(f32(i),f32(j)),0.).r*f32((2-abs(i))*(2-abs(j))); } } return s/16.; }'
    const up = await mk(ctx, 'phosphor.up', ['w', 'k'], ['t', 'up'], 'return vec4f(textureLoad(t,vec2i(xy),0).r*o_w+tent(uv01)*o_k,0.,0.,1.);', { fns: TENT })
    const fin = await mk(ctx, 'phosphor', ['color:3', 'glow', 'curve', 'mix'], ['src', 'l', 'up'], /* wgsl */ `
  let s0=textureLoad(src,vec2i(xy),0); let b=textureLoad(l,vec2i(xy),0); let top=max(max(o_color.r,o_color.g),max(o_color.b,1e-3)); let hue=o_color/top; let deep=pow(hue,vec3f(2.2)); let G2=tent(uv01)*o_glow;
  let hot=mix(pow(hue,vec3f(.5)),vec3f(1.),.2); let v=b.x; var c=mix(deep*.75+hue*.25,hue,sat(b.y*1.6))*v*1.1; c=mix(c,hot*v,sat(b.y*b.y*1.3-.3)); c+=(deep*.95+hue*.05)*G2*(1.15-.5*G2); c=1.-exp(-c*1.35);
  let p=abs(uv01*2.-1.); let R=G.res.xy; let g=(xy/R*2.-1.); let q=g*(1.+o_curve*.16*g.yx*g.yx); let e=(1.-abs(q))*R*.5; let z=60.*px*o_curve; let cd=min(e,vec2f(z)); let tube=mix(1.,smoothstep(-1.,2.,z-length(vec2f(z)-cd))*(1.-.45*o_curve*dot(p*p,p*p)*.5),step(.001,o_curve));
  return vec4f(mix(s0.rgb,c*tube,o_mix),s0.a);`, { fns: TENT })
    return {
      render(_e, f, src, dst) {
        const curve = ev(o.curve ?? 0, f), L = tg.get('ph.lines'), D: GPUTexture[] = [], r = Math.max(4, ev(o.radius ?? 90, f)) * ctx.px
        let q = src; for (let i = 0; i < 6; i++) { const t = tg.get(`ph.s${i}`, ...size(i)); soft.draw(i, t, { first: i ? 0 : 1 }, q); q = t }
        lines.draw(0, L, { local: ev(o.local ?? 0.5, f), size: ev(o.size ?? 8, f), wave: ev(o.wave ?? 1.5, f), 'lv:2': ev(o.levels ?? [0.12, 0.85], f), contrast: ev(o.contrast ?? 1.2, f), beam: ev(o.beam ?? 1, f), noise: ev(o.noise ?? 0.2, f), tear: ev(o.tear ?? 0, f), curve, invert: ev(o.invert ?? 0, f), vert: o.vertical ? 1 : 0 }, src, q)
        for (let i = 0; i < N; i++) { D[i] = tg.get(`ph.d${i}`, ...size(i)); down.draw(i, D[i], { k: 1 }, i ? D[i - 1] : L) }
        const w = D.map((_, i) => Math.exp(-((Math.log2(2 ** (i + 1) * 2) - Math.log2(r)) ** 2) / 3)), sum = w.reduce((a, b) => a + b, 0)
        let u = D[N - 1]; for (let i = N - 2; i >= 0; i--) { const t = tg.get(`ph.u${i}`, ...size(i)); up.draw(i, t, { w: w[i] / sum, k: i === N - 2 ? w[N - 1] / sum : 1 }, D[i], u); u = t }
        fin.draw(0, dst, { 'color:3': ev(color, f), glow: ev(o.glow ?? 1, f), curve, mix: ev(o.mix ?? 1, f) }, src, L, u)
      },
      dispose() { for (const p of [soft, lines, down, up, fin]) p.dispose(); tg.dispose() },
    }
  } }
}
