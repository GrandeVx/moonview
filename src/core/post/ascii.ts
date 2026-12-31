// ASCII: every cell picks the glyph whose *shape* is closest to the light in it (2×3 coverage), so edges stay crisp.
import type { Ctx } from '../engine.ts'
import type { PostDef, PostRT, RGB } from '../types.ts'
import { ev, type Sig } from '../signal.ts'
import { mk, Targets, type Fx } from './kit.ts'

export interface AsciiOpts extends Fx {
  /** line height, design px (default 18); a cell is half as wide */ cell?: Sig
  /** glyphs to choose from, any order. Default: a wide printable set. `' .:-=+*#%@'` for the classic look, `' 01'` for bits */ chars?: string
  /** only this part of the frame, fractions [x, y, w, h], y down */ region?: Sig<[number, number, number, number]>
  /** >1 pushes darks down and exaggerates edges inside a cell (default 1.4) */ contrast?: Sig
  /** brightness of the image before glyph matching (default 1.2) */ gain?: Sig
  /** 1 = dark glyphs on light paper */ invert?: Sig
  /** glyph colour. Default: the hue of the source */ color?: Sig<RGB>
  /** colour between glyphs (default black, or white when inverted) */ bg?: Sig<RGB>
  /** 0 = all glyphs equally bright … 1 = glyph brightness follows the image (default 0.6) */ tone?: Sig
  /** 'shape' (default) or 'luma': glyphs sorted by coverage and picked by brightness only */ match?: 'shape' | 'luma'
}
const CHARS = ' .,:;\'"`-_~=+*^!/\\|()[]{}<>?ilcvxzrstjfoaeuwnmkbdpqyghITLJFCVYXZUSOQ0123456789AKEPRDGHNBMW%&$#@'

/** Render the image as text, in the HUD's own typeface. */
export function ascii(o: AsciiOpts = {}): PostDef {
  return { kind: 'ascii', space: o.space ?? 'display', async create(ctx: Ctx): Promise<PostRT> {
    // atlas: one row of glyphs, 48×96 each, with the coverage of 2×3 sub-cells measured from the pixels
    const gw = 48, gh = 96, chars = [...new Set([...(o.chars ?? CHARS)])], n = chars.length, cols = 32, rows = Math.ceil(n / cols)
    const cv = ctx.host.createCanvas(gw * cols, gh * rows), g = cv.getContext('2d')
    g.fillStyle = '#fff'; g.font = `500 ${gh * 0.94}px "Moon Mono", monospace`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
    const cell = (i: number) => [(i % cols) * gw, Math.floor(i / cols) * gh]
    chars.forEach((c, i) => { const [x, y] = cell(i); g.save(); g.beginPath(); g.rect(x, y, gw, gh); g.clip(); g.fillText(c, x + gw / 2, y + gh * 0.76); g.restore() })
    const im = g.getImageData(0, 0, cv.width, cv.height).data
    const shapes = chars.map((_, i) => { const [x0, y0] = cell(i), s = new Array(6).fill(0); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) s[Math.floor(y / 32) * 2 + (x < gw / 2 ? 0 : 1)] += im[((y0 + y) * cv.width + x0 + x) * 4 + 3] / 255 / (24 * 32); return { i, s, c: s.reduce((a, b) => a + b, 0) / 6 } }).sort((a, b) => a.c - b.c)
    const top = Math.max(1e-3, ...shapes.map(x => x.c)), G = new Float32Array(n * 8)
    shapes.forEach((x, k) => { for (let j = 0; j < 6; j++) G[k * 8 + j] = x.s[j] / top; G[k * 8 + 6] = x.i; G[k * 8 + 7] = x.c / top })
    const atlas = ctx.gpu.tex(cv.width, cv.height, 'rgba8unorm', 'ascii.atlas'); ctx.host.uploadCanvas(cv, atlas)
    const table = ctx.gpu.buffer(G.byteLength, undefined, 'ascii.glyphs'); ctx.gpu.write(table, G)
    const tg = new Targets(ctx), K = ['reg:4', 'cell:2', 'contrast', 'gain', 'invert', 'luma']
    const pick = await ctx.gpu.compute('ascii.pick', [{ name: 'O', as: 'uniform:array<vec4f,3>' }, { name: 'GL', as: 'read:array<array<vec4f,2>>' }, { name: 't', as: 'tex' }, { name: 'outT', as: 'store:rgba16float' }], /* wgsl */ `
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) id:vec3u){ let c=O[1].xy; let o=O[0].xy+vec2f(id.xy)*c; if(any(vec2f(id.xy)*c>=O[0].zw)){return;}
  var v:array<f32,6>; var rgb=vec3f(0.); var mx=0.; var mean=0.;
  for(var j=0;j<6;j++){ var s=vec3f(0.); for(var k=0;k<9;k++){ let q=o+c*(vec2f(f32(j&1),f32(j>>1))+(vec2f(f32(k%3),f32(k/3))+.5)/3.)/vec2f(2.,3.); s+=textureSampleLevel(t,LIN,q/G.res.xy,0.).rgb; } s/=9.; rgb+=s/6.;
    var l=clamp(dot(s,vec3f(.2126,.7152,.0722)),0.,1.); l=mix(l,1.-l,O[2].x); l=clamp(l*O[1].w,0.,1.); v[j]=l; mx=max(mx,l); mean+=l/6.; }
  let ct=O[1].z; var best=1e9; var bi=0.; let N=${n}u;
  if(O[2].y>.5){ bi=GL[min(N-1u,u32(pow(mean,ct)*f32(N)))][1].z; } else {
    // tone first (mean ↔ coverage), then the deviation from it: flat areas get a smooth ramp, edges get glyphs of their shape
    mean=0.; for(var j=0;j<6;j++){ v[j]=pow(v[j]/max(mx,1e-4),ct)*pow(mx,ct); mean+=v[j]/6.; } var sd=0.; for(var j=0;j<6;j++){ sd+=abs(v[j]-mean)/6.; } let ws=.1+min(.6,sd*5.);
    for(var k=0u;k<N;k++){ let a=GL[k]; let e0=mean-a[1].w; var d=5.*e0*e0; for(var j=0;j<6;j++){ let e=(v[j]-mean)-(select(a[1][j-4],a[0][j],j<4)-a[1].w); d+=ws*e*e; } if(d<best-1e-6){best=d; bi=a[1].z;} } }
  textureStore(outT,vec2i(id.xy),vec4f(rgb,bi)); }`)
    const O = ctx.gpu.uniform(48, 'ascii')
    const show = await mk(ctx, 'ascii.show', [...K, 'fg:3', 'bg:3', 'useFg', 'tone', 'mix'], ['t', 'cells', 'atlas'], /* wgsl */ `
  let s0=textureLoad(t,vec2i(xy),0); let q=xy-o_reg.xy; if(any(q<vec2f(0.))||any(q>=o_reg.zw)){return s0;}
  var acc=vec4f(0.); let ts=vec2f(${gw}.,${gh}.); let asz=vec2f(${cv.width}.,${cv.height}.); let m=${Math.max(2, Math.min(5, Math.round(5 / Math.max(0.5, ctx.px))))}; // box filter over the pixel: true coverage at any size
  for(var i=0;i<m*m;i++){ let r=(q+(vec2f(f32(i%m),f32(i/m))+.5)/f32(m)-.5)/o_cell; let id=floor(r); let c=textureLoad(cells,clamp(vec2i(id),vec2i(0),vec2i(textureDimensions(cells))-1),0); let k=round(c.a);
    let u=(vec2f(k-${cols}.*floor(k/${cols}.),floor(k/${cols}.))*ts+clamp((r-id)*ts,vec2f(.5),ts-.5))/asz; acc+=vec4f(c.rgb,1.)*vec4f(vec3f(textureSampleLevel(atlas,LIN,u,0.).a),0.)+vec4f(0.,0.,0.,textureSampleLevel(atlas,LIN,u,0.).a); }
  acc/=f32(m*m); let cov=acc.a; let src=acc.rgb/max(cov,1e-4); let l=max(src.x,max(src.y,src.z)); var ink=src/max(l,1e-3); if(l<1e-3){ink=vec3f(1.);}
  let lum=mix(l,1.-_lum(src),o_invert); ink=mix(ink,src*.35,o_invert); ink=mix(ink,o_fg,o_useFg);
  let k=cov*mix(1.,clamp(lum*o_gain,0.,1.)*.9+.1,o_tone); return mix(s0,vec4f(mix(o_bg,ink,k),s0.a),o_mix);`)
    return {
      render(_e, f, src, dst) {
        const h = Math.max(4, ev(o.cell ?? 18, f)) * ctx.px, r = ev(o.region ?? [0, 0, 1, 1], f) as number[], inv = ev(o.invert ?? 0, f), R = [r[0] * ctx.W, r[1] * ctx.H, r[2] * ctx.W, r[3] * ctx.H]
        const v: any = { 'reg:4': R, 'cell:2': [h / 2, h], contrast: ev(o.contrast ?? 1.4, f), gain: ev(o.gain ?? 1.2, f), invert: inv, luma: o.match === 'luma' ? 1 : 0, 'fg:3': ev(o.color ?? [1, 1, 1], f), 'bg:3': ev(o.bg ?? [inv, inv, inv], f), useFg: o.color ? 1 : 0, tone: ev(o.tone ?? 0.6, f), mix: ev(o.mix ?? 1, f) }
        const cw = Math.ceil(R[2] / v['cell:2'][0]) + 1, ch = Math.ceil(R[3] / h) + 1, cells = tg.get('ascii.cells', cw, ch)
        ctx.gpu.write(O, new Float32Array([...R, h / 2, h, v.contrast, v.gain, inv, v.luma, 0, 0]))
        pick.dispatch(ctx.enc, pick.bind(O, table, src, cells), Math.ceil(cw / 8), Math.ceil(ch / 8))
        show.draw(0, dst, v, src, cells, atlas)
      },
      dispose() { show.dispose(); tg.dispose(); atlas.destroy(); table.destroy(); O.destroy() },
    }
  } }
}
