// Fields: colour as a function of the pixel (SDFs, raymarching, volumetrics, ink, lensing of what lies below).
import type { Ctx } from './engine.ts'
import type { LayerBase, LayerDef } from './types.ts'
import { MoonError, src } from './gpu.ts'
import { wantMedia, type Media } from './media.ts'

export interface FieldOpts extends LayerBase {
  /** helper functions (map(), etc.) */ fns?: string
  /** anti-alias / motion-blur samples per pixel (default 1). Scaled by quality */ samples?: number
  /** names of earlier layers readable as tx_<name>(xy)->vec4f */ inputs?: string[]
  /** numbers for the body: read DATA[D0+i] (vec4f), DN = how many */ data?: Float32Array
  /** pictures the body may read anywhere, at their own resolution: `{ girl: media }` → `pic_girl(uv, blur)` vec4f as displayed, uv from the top left corner, blur in steps of 2×; `cut_girl(uv)` 0..1 where the subject is, if `moon look` cut it out; `tex_girl` size in pixels.
   * `light(rgb)` turns what is read into light that shows exactly so */ media?: Record<string, Media>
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
    const names = o.inputs ?? [], pics = Object.entries(o.media ?? {}).map(([n, m]) => [n, wantMedia(m, 'field')] as const), off = o.data ? ctx.data.add(o.data) : 0
    for (const [n, m] of pics) if (m.kind === 'scan' || !/^\w+$/.test(n)) throw new MoonError(`field media "${n}": pictures and videos only, under a plain name`)
    const mip = pics.length ? await gpu.raster('picture.mip', [{ name: 't', as: 'tex' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ return textureSampleLevel(t,LIN,uv,0.); }', 'rgba8unorm') : null
    const tex = pics.map(([, m]) => gpu.tex(m.width, m.height, 'rgba8unorm', m.file, Math.floor(Math.log2(Math.max(m.width, m.height))) + 1)), shown = pics.map(() => -1)
    const cuts = pics.filter(([, m]) => m.cut).map(([n, m]) => ({ n, m, tex: gpu.tex(m.cut!.width, m.cut!.height, 'rgba8unorm', `${m.file}.cut`), shown: -1 }))
    const prog = await gpu.raster(label, [{ name: '_below', as: 'tex' }, ...names.map(n => ({ name: `_t_${n}`, as: 'tex' as const })), ...pics.map(([n]) => ({ name: `_p_${n}`, as: 'tex' as const })), ...cuts.map(c => ({ name: `_c_${c.n}`, as: 'tex' as const }))], /* wgsl */ `
fn below(xy:vec2f)->vec3f{ return textureSampleLevel(_below,LIN,xy/G.res.xy,0.).rgb; }
${names.map(n => `fn tx_${n}(xy:vec2f)->vec4f{ return textureSampleLevel(_t_${n},LIN,xy/G.res.xy,0.); }`).join('\n')}
${pics.map(([n, m]) => `const tex_${n}=vec2f(${m.width}.,${m.height}.); fn pic_${n}(uv:vec2f,blur:f32)->vec4f{ return textureSampleLevel(_p_${n},LIN,uv,blur); }`).join('\n')}
${cuts.map(c => `fn cut_${c.n}(uv:vec2f)->f32{ let e=min(uv,1.-uv); return textureSampleLevel(_c_${c.n},LIN,uv,0.).r*step(0.,min(e.x,e.y)); }`).join('\n')}
${/fn light\b/.test(o.fns ?? '') ? '' : 'fn light(c:vec3f)->vec3f{ return -log(1.-clamp(c,vec3f(0.),vec3f(.997))); }'}
${o.data ? `const D0=${off}u; const DN=${Math.ceil(o.data.length / 4)}u;` : ''}
${o.fns ? src(`${label}.fns`, o.fns) : ''}
fn shade(xy:vec2f)->vec4f{ let uv=stageUV(xy); let ray=camRay(xy); let ro=ray.o; let rd=ray.d; var col=vec3f(0.); var a=0.;${src(label, body)} return vec4f(col,a); }
fn fs(pxy:vec2f,_uv:vec2f)->vec4f{ var s=vec4f(0.); let id=u32(pxy.x)+u32(pxy.y)*8192u;
  for(var k=0u;k<${aa}u;k++){ let r=h4(id,k*7919u+u32(G.misc.x)*${aa > 1 ? 1 : 0}u); begin(${aa > 1 ? `(f32(k)+r.z)/${aa}.` : '0.5'}); s+=shade((floor(pxy)+${aa > 1 ? 'r.xy' : 'vec2f(.5)'})/${res}); }
  return clamp(s/${aa}.,vec4f(0.),vec4f(6e4)); }`)
    const small = res !== 1 ? gpu.tex(ctx.W * res, ctx.H * res) : null
    const up = small ? await gpu.raster(`${label}.up`, [{ name: 't', as: 'tex' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ return textureSampleLevel(t,LIN,uv,0.); }') : null
    return {
      async render(_e, f, target, below) {
        for (const [i, [, m]] of pics.entries()) { const n = m.at?.(f.t) ?? 0; if (shown[i] === n) continue; shown[i] = n; const p = await m.frame(n), t = tex[i], v = (l: number) => t.createView({ baseMipLevel: l, mipLevelCount: 1 })
          gpu.dev.queue.writeTexture({ texture: t }, p.data as any, { bytesPerRow: p.width * 4 }, [p.width, p.height]); for (let l = 1; l < t.mipLevelCount; l++) mip!.draw(ctx.enc, mip!.bind(v(l - 1)), v(l)) }
        for (const c of cuts) { const n = c.m.at?.(f.t) ?? 0; if (c.shown === n || (c.shown >= 0 && !c.m.cutAt)) continue; c.shown = n; const p = c.m.cutAt ? await c.m.cutAt(n) : c.m.cut!; gpu.dev.queue.writeTexture({ texture: c.tex }, p.data as any, { bytesPerRow: p.width * 4 }, [p.width, p.height]) }
        const bg = prog.bind(below, ...names.map(n => ctx.layerTex(n)), ...tex, ...cuts.map(c => c.tex))
        prog.draw(ctx.enc, bg, small ?? target)
        if (small) up!.draw(ctx.enc, up!.bind(small), target)
      },
      dispose() { small?.destroy(); for (const t of [...tex, ...cuts.map(c => c.tex)]) t.destroy() },
    }
  } }
}
