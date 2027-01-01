// Woodblock printing: flat inks on paper, a key block of lines, and bokashi, the gradation the printer wipes on the wet block by hand.
import type { Ctx } from '../engine.ts'
import type { Frame, PostDef, PostRT, RGB } from '../types.ts'
import { MoonError } from '../gpu.ts'
import { wantMedia, type Media } from '../media.ts'
import { ev, type Sig } from '../signal.ts'
import { mk, pass, Targets, type Fx } from './kit.ts'

/** the hand and the wood: paper fibres, the grain of the block, water that never stops at a straight line */
const WOOD = /* wgsl */ `
fn _grain(q:vec2f)->f32{ let b=q.y*7.+1.9*noise(vec3f(q.x*.55,q.y*.8,3.))+.35*noise(vec3f(q.x*3.,q.y*9.,5.)); let r=.5+.5*sin(b*TAU*1.6); return pow(r,3.)*(.6+.4*noise(vec3f(q.x*1.2,q.y*40.,9.))); }
fn _fibre(q:vec2f)->f32{ let a=noise(vec3f(q*vec2f(9.,60.)+3.*noise(vec3f(q*4.,1.)),11.)); let b=noise(vec3f(rot(q,1.1)*vec2f(7.,70.),12.)); return max(a,b)*.6+.4*noise(vec3f(q*130.,13.)); }
fn _wet(q:vec2f,al:vec2f)->f32{ let ac=vec2f(-al.y,al.x); let s=dot(q,ac); let l=dot(q,al); return .55*noise(vec3f(s*1.7,l*.5,21.))+.30*noise(vec3f(s*7.,l*.9,22.))+.22*noise(vec3f(s*38.,l*1.1,23.)); }
`
export interface BokashiOpts extends Fx {
  /** colour of the pigment. Default Prussian blue */ color?: Sig<RGB>
  /** where the pigment is full and where it has gone, stage units [x, y]. Default: from the top of the frame, half a unit down: ichimonji bokashi, the band of sky of Hokusai and Hiroshige */ from?: Sig<number[]>; to?: Sig<number[]>
  /** 'wipe' a straight gradation (default) · 'ring' around `from`, out to the distance of `to`: atenashi bokashi, drops of water on the block */ kind?: 'wipe' | 'ring'
  /** quantity of pigment (default 1) */ strength?: Sig
  /** shape of the gradation: below 1 it holds longer, above 1 it goes sooner (default 1.4) */ curve?: Sig
  /** how irregular the wet edge is, 0..1 (default .35) */ rough?: Sig
  /** grain of the wood in the pigment, 0..1 (default .35) */ grain?: Sig
}
/** Fuki-bokashi: a gradation wiped by hand on the block. The pigment multiplies what is under it, as ink on paper does. Several of them make a sky. Animate `to` or `mix` and the printer's hand is seen passing. */
export function bokashi(o: BokashiOpts = {}): PostDef {
  const top = (f: Frame) => [0, (f.H / 2 + (f.cam.cy - f.H / 2)) / f.cam.pxScale]
  return pass('bokashi', 'display', o, { 'ink:3': o.color ?? [0.10, 0.22, 0.42], 'a:2': o.from ?? top, 'b:2': o.to ?? (f => { const a = ev(o.from ?? top, f) as number[]; return [a[0], a[1] - 0.5] }), k: o.strength ?? 1, curve: o.curve ?? 1.4, rough: o.rough ?? 0.35, grain: o.grain ?? 0.35 }, /* wgsl */ `
  let q=stageUV(xy); let v=o_b-o_a; let l=max(length(v),1e-3); let d=v/l; ${o.kind === 'ring' ? 'let w=q-o_a; let al=normalize(w+vec2f(1e-5,0.)); var t=length(w)/l; t+=o_rough*.30*(noise(vec3f(q*2.2/l*.5,31.))+.5*noise(vec3f(q*6./l*.5,32.)));' : 'let al=d; var t=dot(q-o_a,d)/l; t+=o_rough*.28*_wet(q,al)*ss(-.05,.25,t);'}
  let g=1.-clamp(t,0.,1.); let edge=pow(g*g*(3.-2.*g),o_curve); let wood=1.-o_grain*.45*_grain(q)*(1.-.5*edge)-o_grain*.18*max(_fibre(q*1.3),0.);
  c=vec4f(src0.rgb*pow(max(o_ink,vec3f(.004)),vec3f(edge*o_k*wood)),src0.a);`, { fns: WOOD })
}

/** inks of the Edo prints, from the darkest: sumi, Prussian blue, indigo, green, vermilion, ochre, pale blue, bare paper */
export const EDO: RGB[] = [[0.10, 0.10, 0.13], [0.10, 0.22, 0.42], [0.27, 0.42, 0.55], [0.33, 0.45, 0.34], [0.74, 0.30, 0.20], [0.84, 0.66, 0.36], [0.62, 0.72, 0.74], [0.93, 0.88, 0.76]]
/** The `n` inks that say most of a picture (k-means): `woodblock({ inks: inksOf(pic, 7) })` */
export function inksOf(m: Media, n = 6): RGB[] {
  const { data, width, height } = wantMedia(m, 'inksOf').pixels, st = Math.max(1, Math.floor(Math.sqrt(width * height / 12000))), P: number[][] = []
  for (let y = 0; y < height; y += st) for (let x = 0; x < width; x += st) { const i = (y * width + x) * 4; P.push([data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]) }
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 * 0.9 + (a[1] - b[1]) ** 2 * 1.6 + (a[2] - b[2]) ** 2 * 0.7
  const C = [P.reduce((a, b) => (a[0] + a[1] + a[2] < b[0] + b[1] + b[2] ? a : b)).slice()]
  while (C.length < Math.max(2, Math.min(12, n))) { let best = P[0], far = -1; for (const p of P) { const d = Math.min(...C.map(c => d2(p, c))); if (d > far) { far = d; best = p } } C.push(best.slice()) }
  for (let r = 0; r < 14; r++) { const S = C.map(() => [0, 0, 0, 0]); for (const p of P) { let b = 0; for (let k = 1; k < C.length; k++) if (d2(p, C[k]) < d2(p, C[b])) b = k; for (let j = 0; j < 3; j++) S[b][j] += p[j]; S[b][3]++ } S.forEach((s, k) => { if (s[3]) C[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]] }) }
  return (C as RGB[]).sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2])
}

export interface WoodblockOpts extends Fx {
  /** one block per ink, 2 to 12. Default `EDO`; `inksOf(media, n)` takes them from a picture */ inks?: RGB[]
  /** colour of the paper. Default the washi of old prints */ paper?: Sig<RGB>
  /** width of the lines of the key block, design px; 0 = none (default 2) */ line?: Sig; /** colour of the lines */ key?: Sig<RGB>
  /** how far, inside each shape, the pigment is wiped away towards the paper, design px (default 150) */ bokashi?: Sig
  /** direction the hand wipes in, radians: the pigment fades that way (default −π/2, down) */ wipe?: Sig
  /** how much of the pigment the wiping takes off, 0..1 (default .6) */ fade?: Sig
  /** size of the shapes: details smaller than this are not carved, design px (default 7) */ carve?: Sig
  /** blocks laid down so far, 0..n: the print grows ink by ink, the lightest first (default all, then the key block) */ blocks?: Sig
  /** each block slips a little: design px (default 1.5) */ slip?: Sig
  /** wood and fibre showing through, 0..1 (default .5) */ grain?: Sig
}
/** The picture as a Japanese print: few inks, carved shapes, each one wiped by hand (fuki-bokashi), sumi lines on washi. */
export function woodblock(o: WoodblockOpts = {}): PostDef {
  const inks = o.inks ?? EDO, n = inks.length
  if (n < 2 || n > 12 || !inks.every(c => c?.length === 3)) throw new MoonError('woodblock: inks is a list of 2 to 12 colours [r, g, b], 0..1')
  const T = /* wgsl */ `const NI=${n}; const INK=array<vec3f,${n}>(${inks.map(c => `vec3f(${c.map(v => Number(v).toFixed(4)).join(',')})`).join(',')});${WOOD}`
  return { kind: 'woodblock', space: o.space ?? 'display', async create(ctx: Ctx): Promise<PostRT> {
    const tg = new Targets(ctx)
    // Kuwahara with eight soft sectors: around each point the calmest directions win. Paint becomes shapes with clean, round borders
    const calm = await mk(ctx, 'woodblock.carve', ['r'], ['t'], /* wgsl */ `var o=vec3f(0.); var ws=0.; let c0=textureLoad(t,vec2i(xy),0).rgb; for(var k=0;k<8;k++){ var m=c0; var v=dot(c0,c0); for(var i=0;i<12;i++){ let c=_at(t,xy+cs(TAU*(f32(k)+(f32(i%3)-1.)*.36)/8.)*o_r*(f32(i/3)+1.)*.25).rgb; m+=c; v+=dot(c,c); } m/=13.; v=max(v/13.-dot(m,m),0.); let w=1./(1e-7+pow(v*600.,4.)); o+=m*w; ws+=w; } return vec4f(o/ws,1.);`)
    const pick = await mk(ctx, 'woodblock.ink', ['k'], ['t'], /* wgsl */ `let c=textureLoad(t,vec2i(xy),0).rgb; var b=0; var d=1e9; for(var i=0;i<NI;i++){ let e=c-INK[i]; let q=dot(e*e,vec3f(.9,1.6,.7)); if(q<d){ d=q; b=i; } } return vec4f(f32(b)/f32(NI-1),_lum(c),0.,1.);`, { fns: T })
    const print = await mk(ctx, 'woodblock.print', ['paper:3', 'line', 'key:3', 'reach', 'dir', 'fade', 'blocks', 'slip', 'grain', 'mix'], ['t', 'I', 'soft1'], /* wgsl */ `
  let s0=textureLoad(t,vec2i(xy),0); let q=stageUV(xy); let al=vec2f(cos(o_dir),-sin(o_dir)); let wood=_grain(q); let fib=_fibre(q); let sheet=o_paper*(1.+.05*fib*o_grain-.03*o_grain);
  let wa=vec2f(-al.y,-al.x); let wob=o_reach*(1.+.5*noise(vec3f(dot(q,wa)*2.3,dot(q,al)*.7,41.))+.14*noise(vec3f(dot(q,wa)*13.,dot(q,al)*.9,42.))); var c=sheet; let r=h1(u32(xy.x)+u32(xy.y)*8192u)-.5;
  for(var b=NI-1;b>=0;b--){ let laid=sat(o_blocks-f32(NI-1-b)); if(laid<=0.){ continue; } let e=h4(u32(b),71u); let p=xy+(e.xy-.5)*2.*o_slip*px; let own=on(p,b); if(own<=0.){ continue; }
    // how much of this shape lies ahead, in the way the hand goes: near its far border the block was wiped
    let side1=vec2f(-al.y,al.x); var run=0.; for(var j=1;j<=26;j++){ run+=on(p+(al*(f32(j)+r)/26.+side1*(fract(f32(j)*.618)-.5)*.42*f32(j)/26.)*wob*px,b)/26.; } var k=1.-o_fade*(1.-smoothstep(.12,.95,run));
    k*=1.-o_grain*(.30*wood+.16*max(fib,0.)+.06*e.z); let ink=INK[b]/max(o_paper,vec3f(.2)); c=mix(c,sheet*pow(clamp(ink,vec3f(.01),vec3f(1.)),vec3f(k)),own*laid); }
  // the key block: where shapes meet
  if(o_line>.01){ let w=o_line*px; var g=vec2f(0.); for(var i=0;i<12;i++){ let d=cs(TAU*f32(i)/12.); let z=_at(soft1,xy+d*w); g+=d*_lum(z.rgb); } let m=length(g)/6.; let ln=smoothstep(.045,.13,m)*sat(o_blocks-f32(NI)+1.)*(1.-.35*o_grain*wood); c=mix(c,o_key,ln*.92); }
  return mix(s0,vec4f(c,s0.a),o_mix);`, { fns: `${T}
fn _idx(p:vec2i)->f32{ return textureLoad(I,clamp(p,vec2i(0),vec2i(G.res.xy)-1),0).r*f32(NI-1); }
fn on(p:vec2f,b:i32)->f32{ let i=vec2i(floor(p-.5)); let f=p-.5-vec2f(i); let k=f32(b); let a=vec4f(_idx(i),_idx(i+vec2i(1,0)),_idx(i+vec2i(0,1)),_idx(i+vec2i(1,1))); let e=vec4f(abs(a-k)<vec4f(.5)); return mix(mix(e.x,e.y,f.x),mix(e.z,e.w,f.x),f.y); }` })
    return { render(_e, f, s, d) {
      const px = ctx.px, r = ev(o.carve ?? 7, f) * px, A = tg.get('wood.a'), B = tg.get('wood.b'), I = tg.get('wood.i')
      calm.draw(0, A, { r: r * 1.6 }, s); calm.draw(1, B, { r }, A); calm.draw(2, A, { r }, B); calm.draw(3, B, { r: r * 0.7 }, A); pick.draw(0, I, { k: 0 }, B)
      print.draw(0, d, { 'paper:3': ev(o.paper ?? [0.94, 0.90, 0.80], f) as number[], line: ev(o.line ?? 2, f), 'key:3': ev(o.key ?? [0.08, 0.08, 0.11], f) as number[], reach: ev(o.bokashi ?? 150, f), dir: ev(o.wipe ?? -Math.PI / 2, f), fade: ev(o.fade ?? 0.6, f), blocks: ev(o.blocks ?? n + 1, f), slip: ev(o.slip ?? 1.5, f), grain: ev(o.grain ?? 0.5, f), mix: ev(o.mix ?? 1, f) }, s, I, B)
    }, dispose() { for (const p of [calm, pick, print]) p.dispose(); tg.dispose() } }
  } }
}
