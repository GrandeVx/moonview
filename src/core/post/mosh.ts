// Datamoshing, done the way a video codec does it. A codec sends one whole picture now and then (a key frame) and in between only where each
// block of pixels has moved to and what is left to correct. Lose the key frame and the next motion drags the wrong picture along.
import type { Ctx } from '../engine.ts'
import type { Frame, PostDef, PostRT } from '../types.ts'
import { ev, type Sig } from '../signal.ts'
import { src as wrap } from '../gpu.ts'
import { mk, Targets, type Fx } from './kit.ts'

export interface MoshOpts extends Fx {
  /** above .5 the image lives on motion alone; below, every frame is sent whole (default 1) */ on?: Sig
  /** seconds at which the picture changes and its key frame is lost: the old one is dragged by the motion of the new one */ cuts?: number[]
  /** seconds at which a key frame does arrive, and the image heals */ keys?: number[]
  /** 0..1 how much the vectors of the frame before are used again: 1 = the same motion over and over, colours bloom (default 0) */ repeat?: Sig
  /** strength of the vectors (default 1) */ push?: Sig
  /** how much of the correction sent with each frame is applied. 1 = edges of the new picture surface as it moves (default), 0 = only smears */ residual?: Sig
  /** a block that matches nothing is sent whole when its error is above this, 0..1 (default 1 = never) */ intra?: Sig
  /** side of a block, design px (default 16) */ block?: number
  /** longest motion looked for between two frames, design px (default 40) */ reach?: number
  /** motion comes from this named layer instead of the image itself */ motion?: string
  /** WGSL body adding a motion of your own: `vel` in stage units per second. Still pictures need one: `'vel = .3*curl(vec3f(uv*2.,T*.2)).xy;'` */ warp?: string
  fns?: string
  /** draw the vectors, 0..1, four times as long as they are */ vectors?: Sig
  /** seconds of preroll before a still. Default: since the last key frame, at most 20 s: a still is then the frame of the film */ memory?: number
}
/** Datamosh: pixels keep their colour and take someone else's motion. */
export function mosh(o: MoshOpts = {}): PostDef {
  const keys = o.keys ?? [], since = (t: number) => t - Math.max(0, ...keys.filter(k => k <= t + 1e-6))
  return { kind: 'mosh', space: o.space ?? 'display', memory: o.memory ?? (t => Math.min(20, since(t) + 0.1)), async create(ctx: Ctx): Promise<PostRT> {
    const B = Math.max(4, Math.round((o.block ?? 16) * ctx.px)), R = Math.max(4, (o.reach ?? 40) * ctx.px), nx = Math.ceil(ctx.W / B), ny = Math.ceil(ctx.H / B), tg = new Targets(ctx)
    const half = await mk(ctx, 'mosh.half', ['k'], ['t'], 'return textureSampleLevel(t,LIN,uv01,0.);')
    // block matching on brightness: a coarse look around, then four times closer; standing still wins when nothing is clearly better
    const find = await mk(ctx, 'mosh.vectors', ['rep'], ['a', 'b', 'a4', 'b4', 'old'], /* wgsl */ `
  let c=(floor(xy)+.5)*${B}.; var best=vec2f(0.); var e=cost2(c,best)*.8; let e0=e; let z=${(R / 6).toFixed(3)};
  for(var j=-6;j<=6;j++){ for(var i=-6;i<=6;i++){ let v=vec2f(f32(i),f32(j))*z; let q=cost4(c,v)+length(v)*${(0.012 / R).toFixed(7)}; if(q<e){ e=q; best=v; } } }
  e=cost2(c,best); var st=z*.5; for(var n=0;n<5;n++){ let m=best; for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ let v=m+vec2f(f32(i),f32(j))*st; let q=cost2(c,v)+length(v)*${(0.004 / R).toFixed(7)}; if(q<e){ e=q; best=v; } } } st*=.5; }
  if(e>e0*.98){ best=vec2f(0.); }
  let was=textureLoad(old,vec2i(xy),0); return vec4f(mix(best,was.xy,o_rep),e,1.);`, { fns: /* wgsl */ `
fn lu(t:texture_2d<f32>,p:vec2f)->f32{ return _lum(textureSampleLevel(t,LIN,p/G.res.xy,0.).rgb); }
fn cost2(c:vec2f,v:vec2f)->f32{ var s=0.; for(var i=0;i<36;i++){ let d=(vec2f(f32(i%6),f32(i/6))+.5)/6.-.5; let p=c+d*${(B * 1.25).toFixed(2)}; s+=abs(lu(a,p)-lu(b,p-v)); } return s/36.; }
fn cost4(c:vec2f,v:vec2f)->f32{ var s=0.; for(var i=0;i<25;i++){ let d=(vec2f(f32(i%5),f32(i/5))+.5)/5.-.5; let p=c+d*${(B * 1.6).toFixed(2)}; s+=abs(lu(a4,p)-lu(b4,p-v)); } return s/25.; }` })
    const move = await mk(ctx, 'mosh.move', ['whole', 'hold', 'res', 'intra', 'push', 'dt'], ['now', 'was', 'img', 'V'], /* wgsl */ `
  let s=textureLoad(now,vec2i(xy),0); if(o_whole>.5){ return s; } let b=vec2i(xy)/${B}; let m=textureLoad(V,b,0);
  let e=vec2i(G.res.xy)-1; let c=(vec2f(b)+.5)*${B}.; let own=_vel(stageUV(c))*vec2f(1.,-1.)*C.e.z*o_dt; let v=vec2i(round(m.xy*o_push+own)); let p=clamp(vec2i(xy)-v,vec2i(0),e);
  if(o_hold>.5){ return textureLoad(img,vec2i(xy),0); }
  if(m.z>o_intra){ return s; }
  let was0=textureLoad(was,clamp(vec2i(xy)-vec2i(round(m.xy)),vec2i(0),e),0); let d=s-was0; let k=smoothstep(.012,.05,max(abs(d.r),max(abs(d.g),abs(d.b)))); // small corrections are not worth sending
  let q=textureLoad(img,p,0); return clamp(q+d*o_res*k,vec4f(0.),vec4f(1.));`, { fns: `${o.fns ? wrap('mosh.fns', o.fns) : ''}fn _vel(uv:vec2f)->vec2f{ var vel=vec2f(0.);${o.warp ? wrap('mosh.warp', o.warp) : ''}return vel; }` })
    const show = await mk(ctx, 'mosh.show', ['mix', 'vec', 'push'], ['now', 'img', 'V'], /* wgsl */ `
  var c=mix(textureLoad(now,vec2i(xy),0),textureLoad(img,vec2i(xy),0),o_mix); if(o_vec<.003){ return c; }
  let b=vec2i(xy)/${B}; var k=0.; for(var j=-2;j<=2;j++){ for(var i=-2;i<=2;i++){ let q=b+vec2i(i,j); if(any(q<vec2i(0))||q.x>=${nx}||q.y>=${ny}){ continue; } let v=textureLoad(V,q,0).xy; let a=(vec2f(q)+.5)*${B}.; let l=length(v); if(l<.6){ k=max(k,(1.-smoothstep(.6,1.4,length(xy-a)/px))*.35); continue; }
    let w=v*min(4.,${B * 2}./l); k=max(k,1.-smoothstep(.5,1.5,sdSeg(xy,a-w,a)/px)); k=max(k,1.-smoothstep(1.6,2.6,length(xy-a)/px)); } }
  return vec4f(mix(c.rgb,vec3f(1.),k*o_vec),c.a);`)
    let k = 0, t = NaN, fresh = true
    return { render(_e, f, s, d) {
      const dt = f.t - t, v = { mix: ev(o.mix ?? 1, f), vec: ev(o.vectors ?? 0, f), push: ev(o.push ?? 1, f) }
      if (!(Math.abs(dt) < 1e-6)) {
        if (!(dt > 0 && dt < 0.5)) fresh = true
        const past = (l: number[]) => l.some(c => t < c - 1e-6 && f.t >= c - 1e-6), whole = fresh || past(keys) || ev(o.on ?? 1, f) <= 0.5, cut = !whole && past(o.cuts ?? []) // before the clock moves on
        k ^= 1; t = f.t
        const N = (n: string, w?: number, h?: number) => tg.get(`${n}${k}`, w, h), P = (n: string, w?: number, h?: number) => tg.get(`${n}${k ^ 1}`, w, h), by = o.motion ? ctx.layerTex(o.motion) : s
        const h = [ctx.W / 2, ctx.H / 2] as const, q = [ctx.W / 8, ctx.H / 8] as const, g = [nx, ny] as const
        half.draw(0, N('mosh.h', ...h), { k: 0 }, by); half.draw(1, tg.get('mosh.q', ctx.W / 4, ctx.H / 4), { k: 0 }, N('mosh.h', ...h)); half.draw(2, N('mosh.e', ...q), { k: 0 }, tg.get('mosh.q', ctx.W / 4, ctx.H / 4))
        const step = fresh ? 1 / f.fps : dt
        if (fresh) for (const n of ['mosh.src', 'mosh.img'] as const) ctx.enc.copyTextureToTexture({ texture: s }, { texture: P(n) }, [ctx.W, ctx.H])
        const rep = fresh ? 0 : cut ? 1 : ev(o.repeat ?? 0, f)
        if (!fresh) find.draw(0, N('mosh.v', ...g), { rep }, N('mosh.h', ...h), P('mosh.h', ...h), N('mosh.e', ...q), P('mosh.e', ...q), P('mosh.v', ...g))
        else half.draw(3, N('mosh.v', ...g), { k: 0 }, P('mosh.v', ...g))
        ctx.enc.copyTextureToTexture({ texture: s }, { texture: N('mosh.src') }, [ctx.W, ctx.H])
        move.draw(0, N('mosh.img'), { whole: +whole, hold: +cut, res: ev(o.residual ?? 1, f) * (1 - rep), intra: ev(o.intra ?? 1, f), push: v.push, dt: step }, s, P('mosh.src'), P('mosh.img'), N('mosh.v', ...g))
        fresh = false
      }
      show.draw(0, d, v, s, tg.get(`mosh.img${k}`), tg.get(`mosh.v${k}`, nx, ny))
    }, reset() { fresh = true; t = NaN }, dispose() { for (const p of [half, find, move, show]) p.dispose(); tg.dispose() } }
  } }
}
