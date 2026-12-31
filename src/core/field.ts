// Fields: colour as a function of the pixel (SDFs, raymarching, volumetrics, ink, lensing of what lies below).
import type { Ctx } from './engine.ts'
import type { LayerBase, LayerDef } from './types.ts'
import { src } from './gpu.ts'

export interface FieldOpts extends LayerBase {
  /** helper functions (map(), etc.) */ fns?: string
  /** anti-alias / motion-blur samples per pixel (default 1). Scaled by quality */ samples?: number
  /** names of earlier layers readable as tx_<name>(xy)->vec4f */ inputs?: string[]
  /** render at a fraction of the resolution (soft volumetrics): 0.5, 0.25 … */ res?: number
}
/**
 * Body scope: uv (stage units, short side -1..1, y up) · xy (pixels) · ro rd (camera ray) · T · P.* · below(xy) light underneath.
 * Write to: col (vec3f) and a (0 = pure light, 1 = opaque).
 */
export function field(body: string, o: FieldOpts = {}): LayerDef {
  return { kind: 'field', blend: 'over', ...o, async create(ctx: Ctx) {
    const { gpu } = ctx, label = o.name ?? 'field', res = o.res ?? 1
    const aa = Math.max(1, Math.round((o.samples ?? 1) * Math.min(4, Math.max(ctx.quality, 0.25))))
    const names = o.inputs ?? []
    const prog = await gpu.raster(label, [{ name: '_below', as: 'tex' }, ...names.map(n => ({ name: `_t_${n}`, as: 'tex' }))], /* wgsl */ `
fn below(xy:vec2f)->vec3f{ return textureSampleLevel(_below,LIN,xy/G.res.xy,0.).rgb; }
${names.map(n => `fn tx_${n}(xy:vec2f)->vec4f{ return textureSampleLevel(_t_${n},LIN,xy/G.res.xy,0.); }`).join('\n')}
${o.fns ? src(`${label}.fns`, o.fns) : ''}
fn shade(xy:vec2f)->vec4f{ let uv=stageUV(xy); let ray=camRay(xy); let ro=ray.o; let rd=ray.d; var col=vec3f(0.); var a=0.;${src(label, body)} return vec4f(col,a); }
fn fs(pxy:vec2f,_uv:vec2f)->vec4f{ var s=vec4f(0.); let id=u32(pxy.x)+u32(pxy.y)*8192u;
  for(var k=0u;k<${aa}u;k++){ let r=h4(id,k*7919u+u32(G.misc.x)*${aa > 1 ? 1 : 0}u); begin(${aa > 1 ? `(f32(k)+r.z)/${aa}.` : '0.5'}); s+=shade((floor(pxy)+${aa > 1 ? 'r.xy' : 'vec2f(.5)'})/${res}); }
  return clamp(s/${aa}.,vec4f(0.),vec4f(6e4)); }`)
    const small = res !== 1 ? gpu.tex(ctx.W * res, ctx.H * res) : null
    const up = small ? await gpu.raster(`${label}.up`, [{ name: 't', as: 'tex' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ return textureSampleLevel(t,LIN,uv,0.); }') : null
    return {
      render(_e, _f, target, below) {
        const bg = prog.bind(below, ...names.map(n => ctx.layerTex(n)))
        prog.draw(ctx.enc, bg, small ?? target)
        if (small) up!.draw(ctx.enc, up!.bind(small), target)
      },
      dispose() { small?.destroy() },
    }
  } }
}
