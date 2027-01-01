// A figure that becomes light: what was a person is a lamp of that shape, and everything around is seen only by it.
import type { Ctx } from '../engine.ts'
import type { PostDef, PostRT, RGB } from '../types.ts'
import { MoonError } from '../gpu.ts'
import { ev, type Sig } from '../signal.ts'
import { mk, Targets, type Fx } from './kit.ts'

export interface FlashlightOpts extends Fx {
  /** name of the layer that holds the figure alone: `picture(clip, { …shot, cut: true, name: 'man', hidden: true })`. Any layer works: its shape is where it is opaque */ by: string
  /** 0 = the picture as it is … 1 = the lamp is on; more for a flash (default 1) */ power?: Sig
  /** colour of the light; the figure itself burns to white (default [1, .95, .86]) */ color?: Sig<RGB>
  /** how much of the daylight goes away, 0..1 (default .75) */ dim?: Sig
  /** light that falls on what is around, times its own colour (default 1) */ spill?: Sig
  /** light hanging in the air (default 1) */ glow?: Sig
  /** how far it reaches, design px (default 420) */ radius?: Sig
  /** name of a (hidden) layer seen through the figure, as through a hole of its shape */ inside?: string
  /** 0 = white light … 1 = `inside` is all there is in the figure (default 1 when there is an `inside`) */ open?: Sig
  /** burning border left around the hole (default 1) */ rim?: Sig
}
/** The figure becomes pure light and lights the scene: L(x) = ∫ over the figure, falling with distance. With `inside` it opens on another picture: zoom on it and you are in. */
export function flashlight(o: FlashlightOpts): PostDef {
  if (!o?.by) throw new MoonError("flashlight({ by: 'man' }): the name of the layer with the figure, e.g. picture(clip, { cut: true, name: 'man', hidden: true })")
  const names = [o.by, ...(o.inside ? [o.inside] : [])]
  return { kind: 'flashlight', space: o.space ?? 'hdr', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx), N = Math.max(3, Math.floor(Math.log2(Math.min(ctx.W, ctx.H) / 5))), size = (i: number): [number, number] => [ctx.W / 2 ** (i + 1), ctx.H / 2 ** (i + 1)]
    const down = await mk(ctx, 'flashlight.down', ['first'], ['t'], /* wgsl */ `let e=1./vec2f(textureDimensions(t)); var s=0.; for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ let c=textureSampleLevel(t,LIN,uv01+e*1.2*vec2f(f32(i),f32(j)),0.); s+=select(c.r,sat(c.a),o_first>.5)*f32((2-abs(i))*(2-abs(j))); } } return vec4f(s/16.,0.,0.,1.);`)
    const TENT = 'fn tent(u:vec2f)->f32{ let e=1./vec2f(textureDimensions(up)); var s=0.; for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ s+=textureSampleLevel(up,LIN,u+e*vec2f(f32(i),f32(j)),0.).r*f32((2-abs(i))*(2-abs(j))); } } return s/16.; }'
    const up = await mk(ctx, 'flashlight.up', ['w', 'k'], ['t', 'up'], 'return vec4f(textureLoad(t,vec2i(xy),0).r*o_w+tent(uv01)*o_k,0.,0.,1.);', { fns: TENT })
    const fin = await mk(ctx, 'flashlight', ['power', 'color:3', 'dim', 'spill', 'glow', 'open', 'rim', 'mix'], ['src', 'up', 'near', 'fig', ...(o.inside ? ['ins'] : [])], /* wgsl */ `
  let s0=textureLoad(src,vec2i(xy),0); let b=textureSampleLevel(near,LIN,uv01,0.).r; let m=max(sat(textureLoad(fig,vec2i(xy),0).a),ss(.35,.75,b)); let S=tent(uv01); let on=sat(o_power); let L=o_color*S*o_power;
  let air=s0.rgb*mix(1.,1.-o_dim,on)+(s0.rgb+.012)*o_color*pow(S,.8)*o_power*o_spill*16.+L*o_glow*1.6*(.25+S);
  let white=mix(o_color,vec3f(1.),.75)*(4.5+3.*o_power); var core=mix(s0.rgb,white,on);
  ${o.inside ? 'let rim=pow(sat(1.02-b*1.04),1.3)*o_rim; core=core*pow(1.-o_open,2.5)+(textureLoad(ins,vec2i(xy),0).rgb+mix(o_color,vec3f(1.),.5)*rim*5.*min(o_power,2.))*o_open;' : ''}
  return vec4f(mix(s0.rgb,mix(air,core,m),o_mix),max(s0.a,m*on));`, { fns: TENT })
    const weights = (R: number) => { const w = new Array(N).fill(0); let sum = 0; for (let x = 1; x < 11; x += 0.05) { const s = 2 ** x, d = s ** 0.12 * Math.exp(-((s / R) ** 2)); w[Math.min(N - 1, Math.max(0, Math.round(Math.log2(s * ctx.px) - 0.9)))] += d; sum += d } return w.map(x => x / sum) }
    return {
      render(_e, f, src, dst) {
        const power = Math.max(0, ev(o.power ?? 1, f)), D: GPUTexture[] = [], w = weights(Math.max(8, ev(o.radius ?? 420, f)) / 2), [fig, ins] = names.map(n => ctx.layerTex(n))
        for (let i = 0; i < N; i++) { D[i] = tg.get(`fl.d${i}`, ...size(i)); down.draw(i, D[i], { first: i ? 0 : 1 }, i ? D[i - 1] : fig) }
        let u = D[N - 1]; for (let i = N - 2; i >= 0; i--) { const t = tg.get(`fl.u${i}`, ...size(i)); up.draw(i, t, { w: w[i], k: i === N - 2 ? w[N - 1] : 1 }, D[i], u); u = t }
        fin.draw(0, dst, { power, 'color:3': ev(o.color ?? [1, 0.95, 0.86], f), dim: ev(o.dim ?? 0.75, f), spill: ev(o.spill ?? 1, f), glow: ev(o.glow ?? 1, f), open: o.inside ? ev(o.open ?? 1, f) : 0, rim: ev(o.rim ?? 1, f), mix: ev(o.mix ?? 1, f) }, src, u, D[Math.min(N - 1, Math.max(0, Math.round(Math.log2(10 * ctx.px))))], fig, ...(ins ? [ins] : []))
      },
      dispose() { for (const p of [down, up, fin]) p.dispose(); tg.dispose() },
    }
  } }
}
