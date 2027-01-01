// The image as an object: print, tape, tube, tone. Display space by default; fades and frames in final space.
import type { Ctx } from '../engine.ts'
import type { Frame, PostDef, PostRT, RGB } from '../types.ts'
import { ev, hash, smooth, type Sig } from '../signal.ts'
import { MoonError } from '../gpu.ts'
import { FILTERS } from '../picture.ts'
import { at, mk, pass, type Center, type Fx } from './kit.ts'

/** Halftone print. `cell` design px (default 9), `angle` radians (default 0.4), kind 'dot' | 'line' | 'cross', `invert` 1 = black ink dots on paper, `color` ink of the light parts, `bg`, `soft` 0..1 edge. */
export function halftone(o: Fx & { cell?: Sig; angle?: Sig; kind?: 'dot' | 'line' | 'cross'; invert?: Sig; color?: Sig<RGB>; bg?: Sig<RGB>; soft?: Sig } = {}): PostDef {
  const kind = o.kind ?? 'dot'
  return pass('halftone', 'display', o, { cell: o.cell ?? 9, angle: o.angle ?? 0.4, invert: o.invert ?? 0, 'fg:3': o.color ?? [1, 1, 1], 'bg:3': o.bg ?? [0, 0, 0], soft: o.soft ?? 0 }, /* wgsl */ `
  let h=max(o_cell*px,2.); let q=rot(xy,o_angle)/h; var cov=0.;
  ${kind === 'dot' ? `for(var j=0;j<9;j++){ let id=floor(q)+vec2f(f32(j%3),f32(j/3))-1.; let p=rot((id+.5)*h,-o_angle); let v=_tone(p,h); let r=sqrt(v/PI)*(1.+.42*pow(v,6.)); let e=(.6+o_soft*h*.4)/h; cov=max(cov,(1.-smoothstep(r-e,r+e,length(q-id-.5)))*step(.004,v)); }`
      : `let v=_tone(xy,h*.7); let e=(.7+o_soft*h*.4)/h; let a=abs(fract(q.y)-.5); cov=1.-smoothstep(v*.5-e,v*.5+e,a); cov*=smoothstep(0.,.03,v);${kind === 'cross' ? 'let b=abs(fract(q.x)-.5); let w=sat(v*2.-1.); cov=max(1.-smoothstep(min(v,.5)*.5-e,min(v,.5)*.5+e,a),(1.-smoothstep(w*.5-e,w*.5+e,b))*step(.01,w));' : ''}`}
  c=vec4f(mix(o_bg,o_fg,mix(cov,1.-cov,o_invert)),src0.a);`, { fns: `fn _tone(p:vec2f,h:f32)->f32{ var s=vec3f(0.); for(var i=0;i<9;i++){ s+=_at(_src,p+(vec2f(f32(i%3),f32(i/3))-1.)*h*.3).rgb; } let l=clamp(_lum(s/9.),0.,1.); return mix(l,1.-l,o_invert); }` })
}

const BAYER = (() => { let m = [[0]]; for (let k = 0; k < 3; k++) { const n = m.length, r = Array.from({ length: n * 2 }, () => new Array(n * 2).fill(0)); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = m[y][x] * 4; r[y][x] = v; r[y][x + n] = v + 2; r[y + n][x] = v + 3; r[y + n][x + n] = v + 1 } m = r } return new Float32Array(m.flat().map(v => (v + 0.5) / 64)) })()
let blueCache: Float32Array | undefined
/** void-and-cluster blue noise, 64×64 */
function blueNoise() {
  if (blueCache) return blueCache
  const n = 64, N = n * n, E = new Float32Array(N), on = new Uint8Array(N), rank = new Float32Array(N), K = new Float32Array(N)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const dx = Math.min(x, n - x), dy = Math.min(y, n - y); K[y * n + x] = Math.exp(-(dx * dx + dy * dy) / (2 * 1.9 * 1.9)) }
  const add = (p: number, s: number) => { const px = p % n, py = (p / n) | 0; for (let y = 0; y < n; y++) { const r = ((y - py + n) % n) * n; for (let x = 0; x < n; x++) E[y * n + x] += s * K[r + ((x - px + n) % n)] } on[p] = s > 0 ? 1 : 0 }
  const find = (want: number, hi: boolean) => { let b = -1, v = hi ? -Infinity : Infinity; for (let i = 0; i < N; i++) if (on[i] === want && (hi ? E[i] > v : E[i] < v)) { v = E[i]; b = i } return b }
  let c = 0; for (let i = 0; c < N / 10; i++) { const p = Math.floor(hash(i + 991) * N); if (!on[p]) { add(p, 1); c++ } }
  for (let i = 0; i < 2000; i++) { const a = find(1, true); add(a, -1); const b = find(0, false); add(b, 1); if (a === b) break }
  const E0 = E.slice(), on0 = on.slice()
  for (let r = c - 1; r >= 0; r--) { const a = find(1, true); add(a, -1); rank[a] = r }
  E.set(E0); on.set(on0); for (let r = c; r < N; r++) { const b = find(0, false); add(b, 1); rank[b] = r }
  return (blueCache = rank.map(v => (v + 0.5) / N))
}
/** error diffusion: how much of the error of an earlier dot (dx, dy) lands on this one */
const SPREAD: Record<string, [number, number, number][]> = {
  floyd: [[-1, 0, 7 / 16], [-1, -1, 1 / 16], [0, -1, 5 / 16], [1, -1, 3 / 16]],
  atkinson: [[-1, 0, 1 / 8], [-2, 0, 1 / 8], [-1, -1, 1 / 8], [0, -1, 1 / 8], [1, -1, 1 / 8], [0, -2, 1 / 8]],
}
export interface DitherOpts extends Fx {
  /** tones per channel (default 2) */ levels?: Sig
  /** 'bayer' crosshatched, retro (default) · 'blue' organic grain · 'floyd' Floyd–Steinberg error diffusion, faithful · 'atkinson' the old Macintosh: brighter, clean whites and blacks */ kind?: 'bayer' | 'blue' | 'floyd' | 'atkinson'
  /** side of a dot, design px (default 4) */ size?: Sig
  /** by luminance (default) or each colour channel by itself */ mono?: boolean
  /** colours of the unlit and lit dots; without them the dots keep the hue of the image */ ink?: Sig<RGB>; paper?: Sig<RGB>
  /** before the dots: contrast around mid grey (default 1), light added (default 0), detail pushed out (default 0, try .6) */ contrast?: Sig; lift?: Sig; crisp?: Sig
  /** exponent on the tones: 2.2 = the dots, seen from afar, are as light as the image; 1 = airier shadows. Default 1, 'floyd' 2.2 */ gamma?: Sig
  /** 'bayer' and 'blue': the pattern travels with this point instead of being glued to the glass */ stick?: Center
}
/** Few tones made of dots. `kind` chooses how: a fixed pattern or the error handed on to the neighbours. */
export function dither(o: DitherOpts = {}): PostDef {
  const kind = o.kind ?? 'bayer', near = SPREAD[kind], two = o.ink !== undefined || o.paper !== undefined
  if (!near && kind !== 'bayer' && kind !== 'blue') throw new MoonError(`dither: kind "${kind}" is not one of bayer blue floyd atkinson`)
  const TONE = /* wgsl */ `fn _dot(t:texture_2d<f32>,id:vec2f,z:f32,tone:vec4f)->vec3f{ let k=i32(min(4.,ceil(z))); var c=vec3f(0.); for(var i=0;i<k*k;i++){ c+=textureSampleLevel(t,LIN,(id+(vec2f(f32(i%k),f32(i/k))+.5)/f32(k))*z/G.res.xy,0.).rgb; } c/=f32(k*k);
  if(tone.z>0.){ var b=vec3f(0.); for(var i=0;i<8;i++){ b+=textureSampleLevel(t,LIN,(id+.5+cs(TAU*f32(i)/8.)*2.2)*z/G.res.xy,0.).rgb; } c+=(c-b/8.)*tone.z*2.; }
  return pow(clamp((c-.5)*tone.x+.5+tone.y,vec3f(0.),vec3f(1.)),vec3f(tone.w)); }`
  const SHOW = o.mono === false ? 'let g=q;' : two ? 'let g=vec3f(q.x);' : 'let g=mix(vec3f(1.),hue/max(max(hue.x,max(hue.y,hue.z)),1e-3),step(1e-3,_lum(hue)))*q.x;'
  const END = /* wgsl */ `${SHOW} return mix(s0,vec4f(${two ? 'mix(o_ink,o_paper,g)' : 'g'},s0.a),o_mix);`, OPT = ['levels', 'size', 'mix', 'tone:4', 'ink:3', 'paper:3', 'off:2']
  const vals = (f: Frame, px: number) => { const z = Math.max(1, Math.round(ev(o.size ?? 4, f) * px)), p = o.stick ? at(o.stick, f) : [0, 0]; return { z, v: { levels: ev(o.levels ?? 2, f), size: z, mix: ev(o.mix ?? 1, f), 'tone:4': [ev(o.contrast ?? 1, f), ev(o.lift ?? 0, f), ev(o.crisp ?? 0, f), ev(o.gamma ?? (kind === 'floyd' ? 2.2 : 1), f)], 'ink:3': ev(o.ink ?? [0, 0, 0], f) as number[], 'paper:3': ev(o.paper ?? [1, 1, 1], f) as number[], 'off:2': [Math.round(p[0] / z), Math.round(p[1] / z)] } } }
  return { kind: 'dither', space: o.space ?? 'display', async create(ctx: Ctx): Promise<PostRT> {
    if (near) {
      // Every dot waits for the ones before it. Rows run together, each two dots behind the row above: 256 rows at a time, one step per column.
      const cells = ctx.W * ctx.H / Math.max(1, Math.floor(ctx.px * (typeof o.size === 'function' ? 1 : (o.size as number) ?? 4))) ** 2 + (ctx.W + ctx.H) * 2, E = ctx.gpu.buffer(Math.ceil(cells) * 16, undefined, 'dither.error'), V = ctx.gpu.buffer(Math.ceil(cells) * 16, undefined, 'dither.dots'), U = ctx.gpu.uniform(48, 'dither')
      const run = await ctx.gpu.compute(`dither.${kind}`, [{ name: 't', as: 'tex' }, { name: 'U', as: 'uniform:array<vec4f,3>' }, { name: 'E', as: 'rw:array<vec4f>' }, { name: 'V', as: 'rw:array<vec4f>' }], /* wgsl */ `${TONE}
fn err(x:i32,y:i32,w:i32)->vec3f{ if(x<0||y<0||x>=w){ return vec3f(0.); } return E[y*w+x].rgb; }
@compute @workgroup_size(256) fn main(@builtin(local_invocation_index) li:u32){ begin(.5); let w=i32(U[0].x); let h=i32(U[0].y); let L=max(1.,U[0].w-1.);
  for(var s=0;s<i32(U[2].x);s++){ for(var k=0;k<i32(U[2].y);k++){ let y=s*256+i32(li); let x=k-2*i32(li);
    if(y<h&&x>=0&&x<w){ var c=_dot(t,vec2f(f32(x),f32(y)),U[0].z,U[1]); ${o.mono === false ? '' : 'c=vec3f(dot(c,vec3f(.2126,.7152,.0722)));'}
      c+=${near.map(([dx, dy, k]) => `err(x${dx < 0 ? dx : `+${dx}`},y${dy < 0 ? dy : `+${dy}`},w)*${k}`).join('+')};
      let q=clamp(round(c*L)/L,vec3f(0.),vec3f(1.)); E[y*w+x]=vec4f(clamp(c-q,vec3f(-1.),vec3f(1.)),0.); V[y*w+x]=vec4f(q,1.); }
    storageBarrier(); } } }`)
      const p = await mk(ctx, 'dither', OPT, ['t'], /* wgsl */ `let s0=textureLoad(t,vec2i(xy),0); let hue=_at(t,(floor(xy/o_size)+.5)*o_size).rgb; let w=i32(ceil(G.res.x/o_size)); let id=vec2i((xy-.01)/o_size); let q=V[id.y*w+id.x].rgb; ${END}`, { binds: [{ name: 'V', as: 'read:array<vec4f>' }] })
      return { render(_e, f, s, d) {
        const { z, v } = vals(f, ctx.px), w = Math.ceil(ctx.W / z), h = Math.ceil(ctx.H / z)
        ctx.gpu.write(U, new Float32Array([w, h, z, v.levels, ...v['tone:4'], Math.ceil(h / 256), w + 2 * 255 + 1, 0, 0])); run.dispatch(ctx.enc, run.bind(s, U, E, V), 1); p.draw(0, d, v, s, V as any)
      }, dispose() { p.dispose(); E.destroy(); V.destroy(); U.destroy() } }
    }
    const blue = kind === 'blue', n = blue ? 64 : 8, m = blue ? blueNoise() : BAYER, tex = ctx.gpu.tex(n, n, 'rgba16float', 'dither'), h = new Uint16Array(n * n * 4)
    m.forEach((v, i) => { const e = Math.floor(Math.log2(v)); h[i * 4] = ((e + 15) << 10) | Math.min(1023, Math.round((v / 2 ** e - 1) * 1024)) })
    ctx.gpu.dev.queue.writeTexture({ texture: tex }, h, { bytesPerRow: n * 8 }, [n, n])
    const p = await mk(ctx, 'dither', OPT, ['t', 'M'], /* wgsl */ `
  let s0=textureLoad(t,vec2i(xy),0); let id=floor((xy-.01)/o_size); let c=_dot(t,id,o_size,o_tone); let hue=c;
  let th=textureLoad(M,(vec2i(id-o_off)%${n}+${n})%${n},0).r; let L=max(1.,o_levels-1.);
  let q=floor(${o.mono === false ? 'c' : 'vec3f(clamp(_lum(c),0.,1.))'}*L+th*.998)/L; ${END}`, { fns: TONE })
    return { render(_e, f, s, d) { p.draw(0, d, vals(f, ctx.px).v, s, tex) }, dispose() { p.dispose(); tex.destroy() } }
  } }
}
/** One bit: every dot is ink or paper, nothing between. `dither` with Atkinson's error diffusion, dots of 3, some contrast; every option of `dither` works. Put it in `space: 'final'` to include the HUD. */
export const onebit = (o: DitherOpts = {}) => dither({ kind: 'atkinson', size: 3, ink: [0, 0, 0], paper: [1, 1, 1], contrast: 1.15, crisp: 0.5, ...o, levels: 2 })
/** Scan lines: `size` design px per line (default 4), `strength` (default 0.35), `roll` lines per second drifting down (default 0). Bright lines swell, brightness is preserved. */
export const scanlines = (o: Fx & { size?: Sig; strength?: Sig; roll?: Sig } = {}) => pass('scanlines', 'display', o, { size: o.size ?? 4, strength: o.strength ?? 0.35, roll: o.roll ?? 0 }, /* wgsl */ `
  let h=max(o_size*px,2.); let l=_lum(src0.rgb); let w=.5+.5*cos(TAU*(xy.y/h-o_roll*T)); let k=o_strength*(1.-.55*sat(l)); c=vec4f(src0.rgb*(1.-k*w)*(1.+k*.35),src0.a);`)
/** Reduce to `levels` tones (default 4); `soft` 0..1 blurs the steps (default 0.05). */
export const posterize = (o: Fx & { levels?: Sig; soft?: Sig } = {}) => pass('posterize', 'display', o, { levels: o.levels ?? 4, soft: o.soft ?? 0.05 }, /* wgsl */ `
  let L=max(o_levels-1.,1.); let l=clamp(_lum(src0.rgb),0.,1.); let x=l*L; let f=fract(x); let q=(floor(x)+smoothstep(.5-.5*o_soft-.01,.5+.5*o_soft+.01,f))/L; c=vec4f(src0.rgb*q/max(l,1e-4),src0.a);`)
/** Contour drawing. `width` design px (default 1.5), `strength` (default 1.5), `keep` how much of the image stays under the lines (default 0), `color` of the lines (default: hue of the image), `threshold` (default 0.06), `ink` 1 = darken instead of lighten. */
export const edges = (o: Fx & { width?: Sig; strength?: Sig; keep?: Sig; color?: Sig<RGB>; threshold?: Sig; ink?: Sig } = {}) => pass('edges', 'display', o, { width: o.width ?? 1.5, strength: o.strength ?? 1.5, keep: o.keep ?? 0, 'color:3': o.color ?? [1, 1, 1], threshold: o.threshold ?? 0.06, ink: o.ink ?? 0 }, /* wgsl */ `
  let e=max(o_width*px,.6); var gx=0.; var gy=0.; var hue=vec3f(0.); for(var j=-1;j<=1;j++){ for(var i=-1;i<=1;i++){ let d=vec2f(f32(i),f32(j)); let s=_at(_src,xy+d*e).rgb; hue=max(hue,s); let l=sqrt(max(_lum(s),0.)); gx+=l*d.x*(2.-abs(d.y)); gy+=l*d.y*(2.-abs(d.x)); } }
  let g=length(vec2f(gx,gy))*.25; let k=clamp(smoothstep(o_threshold,o_threshold+.12,g)*g*o_strength*1.6,0.,1.);
  c=vec4f(mix(src0.rgb*o_keep+hue/max(max(hue.x,max(hue.y,hue.z)),1e-3)*o_color*k,mix(vec3f(1.),src0.rgb,o_keep)*(1.-k),o_ink),src0.a);`)
/** Unsharp mask without halos: `amount` (default 0.6), `radius` design px (default 1.5). */
export const sharpen = (o: Fx & { amount?: Sig; radius?: Sig } = {}) => pass('sharpen', 'display', o, { amount: o.amount ?? 0.6, radius: o.radius ?? 1.5 }, /* wgsl */ `
  let e=max(o_radius*px,.75); var b=src0.rgb*2.; var lo=src0.rgb; var hi=lo; for(var i=0;i<8;i++){ let s=_at(_src,xy+cs(TAU*f32(i)/8.)*e).rgb; b+=s; lo=min(lo,s); hi=max(hi,s); } let d=(src0.rgb-b/10.)*o_amount*2.; let m=(hi-lo)*.25; c=vec4f(max(clamp(src0.rgb+d,lo-m,hi+m),vec3f(0.)),src0.a);`)
/** Colour grade: `contrast` around mid grey (S-curve, default 1), `lift` blacks, `gamma` mids, `gain` whites (numbers or [r,g,b]), `saturation`, `tint`. */
export const grade = (o: Fx & { contrast?: Sig; lift?: Sig<number | RGB>; gamma?: Sig<number | RGB>; gain?: Sig<number | RGB>; saturation?: Sig; tint?: Sig<RGB> } = {}) => {
  const v3 = (s: any, d: number) => (f: Frame) => { const v = ev(s ?? d, f); return Array.isArray(v) ? v : [v, v, v] }
  return pass('grade', 'display', o, { contrast: o.contrast ?? 1, 'lift:3': v3(o.lift, 0), 'gam:3': v3(o.gamma, 1), 'gain:3': v3(o.gain, 1), sat: o.saturation ?? 1, 'tint:3': o.tint ?? [1, 1, 1] }, /* wgsl */ `
  var x=clamp(src0.rgb*o_gain+o_lift*(1.-src0.rgb),vec3f(0.),vec3f(1.)); x=pow(x,1./max(o_gam,vec3f(.01))); let k=max(o_contrast,.01); let a=pow(x*2.,vec3f(k))*.5; let b=1.-pow((1.-x)*2.,vec3f(k))*.5; x=select(b,a,x<vec3f(.5));
  c=vec4f(max(mix(vec3f(_lum(x)),x,o_sat),vec3f(0.))*o_tint,src0.a);`)
}
/** Map luminance to a gradient `dark` → (`mid`) → `light`. Default ink [.06,.06,.08] on paper [.96,.94,.9]; swap them for paper on ink. */
export const duotone = (o: Fx & { dark?: Sig<RGB>; mid?: Sig<RGB>; light?: Sig<RGB> } = {}) => pass('duotone', 'display', o, { 'dark:3': o.dark ?? [0.06, 0.06, 0.08], 'light:3': o.light ?? [0.96, 0.94, 0.9], 'mid:3': o.mid ?? [0, 0, 0] }, `
  let l=clamp(_lum(src0.rgb),0.,1.); c=vec4f(${o.mid ? 'mix(mix(o_dark,o_mid,sat(l*2.)),o_light,sat(l*2.-1.))' : 'mix(o_dark,o_light,l)'},src0.a);`)
/** ramps for `palette`: [place 0..1, r, g, b] from the darkest tone to the brightest */
export const PALETTES: Record<string, number[][]> = {
  blueprint: [[0, 0.01, 0.02, 0.07], [0.38, 0.02, 0.1, 0.62], [0.62, 0.12, 0.32, 1], [0.84, 0.72, 0.85, 1], [1, 1, 1, 1]],
  thermal: [[0, 0.01, 0, 0.05], [0.2, 0.16, 0.02, 0.42], [0.42, 0.72, 0.05, 0.38], [0.62, 0.98, 0.35, 0.08], [0.82, 1, 0.8, 0.2], [1, 1, 1, 0.92]],
  spectral: [[0, 0, 0, 0], [0.14, 0.2, 0, 0.5], [0.3, 0, 0.25, 1], [0.46, 0, 0.85, 0.75], [0.6, 0.3, 1, 0.1], [0.74, 1, 0.85, 0], [0.88, 1, 0.25, 0.05], [1, 1, 0.92, 0.9]],
  marble: [[0, 0.02, 0.022, 0.03], [0.35, 0.24, 0.24, 0.26], [0.7, 0.68, 0.66, 0.64], [1, 1, 0.985, 0.95]],
  silver: [[0, 0, 0, 0], [0.25, 0.1, 0.11, 0.12], [0.5, 0.42, 0.43, 0.44], [0.75, 0.8, 0.8, 0.8], [1, 1, 1, 1]],
  xray: [[0, 0.93, 0.97, 1], [0.4, 0.45, 0.66, 0.8], [0.75, 0.05, 0.16, 0.26], [1, 0, 0.02, 0.05]],
  sepia: [[0, 0.05, 0.03, 0.02], [0.5, 0.5, 0.36, 0.24], [1, 1, 0.94, 0.82]],
  gold: [[0, 0.01, 0.01, 0.01], [0.45, 0.36, 0.2, 0.06], [0.75, 0.92, 0.66, 0.28], [1, 1, 0.97, 0.86]],
  acid: [[0, 0, 0.01, 0], [0.4, 0.02, 0.3, 0.1], [0.7, 0.5, 1, 0.1], [1, 0.98, 1, 0.85]],
  blood: [[0, 0.01, 0, 0], [0.5, 0.55, 0, 0.02], [0.8, 1, 0.25, 0.15], [1, 1, 0.93, 0.88]],
}
/**
 * Tones become colours along a ramp. `ramp`: a name (blueprint thermal spectral marble silver xray sepia gold acid blood) or your own stops `[[0,[r,g,b]], [.5,[…]], [1,[…]]]` (2 to 8, colours 0..1).
 * `shift` slides the ramp (wraps when `cycle` > 1 repeats it), `bands` cuts it in flat steps (0 = smooth), `keep` 0..1 how much of the original colour stays. `mix` brings it in.
 */
export const palette = (o: Fx & { ramp?: string | [number, number[]][]; shift?: Sig; cycle?: Sig; bands?: Sig; keep?: Sig } = {}) => {
  const r = o.ramp ?? 'blueprint', st = typeof r === 'string' ? PALETTES[r] : r.map(([t, c]) => [t, ...c]); if (!st) throw new MoonError(`palette "${r}": ${Object.keys(PALETTES).join(', ')} or your own stops`)
  if (st.length < 2 || st.length > 8) throw new MoonError('palette: 2 to 8 stops'); const l = (v: number) => v.toFixed(5)
  return pass('palette', 'display', o, { shift: o.shift ?? 0, cycle: o.cycle ?? 1, bands: o.bands ?? 0, keep: o.keep ?? 0 }, /* wgsl */ `
  let l0=clamp(_lum(src0.rgb),0.,1.); var l=l0*o_cycle+o_shift; if(o_cycle>1.||o_shift!=0.){ l=1.-abs(fract(l*.5)*2.-1.); } if(o_bands>1.){ l=min(floor(l*o_bands),o_bands-1.)/(o_bands-1.); }
  let q=array<vec4f,${st.length}>(${st.map(s => `vec4f(${l(s[1])},${l(s[2])},${l(s[3])},${l(s[0])})`).join(',')}); var g=q[0].rgb;
  for(var i=1;i<${st.length};i++){ g=mix(g,q[i].rgb,sat((l-q[i-1].w)/max(q[i].w-q[i-1].w,1e-4))); }
  c=vec4f(mix(g,src0.rgb,o_keep),src0.a);`)
}
/** Black and white film. `filter` = coloured glass before the lens: 'none' 'red' (skin turns pale and smooth) 'orange' 'green' 'blue' or weights [r,g,b]; `contrast` (default 1.1), `tone` colour of the paper white. */
export const mono = (o: Fx & { filter?: keyof typeof FILTERS | RGB; contrast?: Sig; tone?: Sig<RGB> } = {}) => {
  const w = o.filter === undefined ? FILTERS.none : typeof o.filter === 'string' ? FILTERS[o.filter] : o.filter; if (!w) throw new MoonError(`mono: filter ${Object.keys(FILTERS).join(', ')} or [r, g, b]`)
  return pass('mono', 'display', o, { 'w:3': w, contrast: o.contrast ?? 1.1, 'tone:3': o.tone ?? [1, 1, 1] }, 'let l=clamp(dot(src0.rgb,o_w),0.,1.); c=vec4f(clamp(mix(vec3f(l),vec3f(l*l*(3.-2.*l)),o_contrast-1.),vec3f(0.),vec3f(1.))*o_tone,src0.a);')
}
/** Digital glitch in bursts: slices slide, a few blocks repeat, colours split. `amount` 0..1 (default 0.5; drive it with `f => f.hit('snare')`), `rate` changes per second (default 12), `split` colour offset design px (default 5), `burst` 0..1 share of time it is active (default 1). */
export const glitch = (o: Fx & { amount?: Sig; rate?: Sig; split?: Sig; burst?: Sig } = {}) => pass('glitch', 'display', o, { amount: o.amount ?? 0.5, rate: o.rate ?? 12, split: o.split ?? 5, burst: o.burst ?? 1 }, /* wgsl */ `
  let k=u32(floor(G.time.x*o_rate)+.5); if(h1(k*31u+u32(G.misc.y))<o_burst&&o_amount>0.){ let y=xy.y/px; let x=xy.x/px; var dx=0.; var hot=0.;
    for(var i=0u;i<3u;i++){ let h=array<f32,3>(190.,64.,14.)[i]; let r=h4(u32(floor((y+h1(k+i)*h)/h)),k*7u+i); if(r.x<o_amount*array<f32,3>(.16,.12,.1)[i]){ dx+=(r.y-.5)*pow(r.z,2.)*array<f32,3>(420.,240.,120.)[i]*(.4+o_amount); hot=1.; } }
    let b=h4(u32(floor(x/180.))+u32(floor(y/44.))*97u,k*13u); var q=xy+vec2f(dx,0.)*px; if(b.x<o_amount*.03){ q+=(b.yz-.5)*vec2f(300.,160.)*px; hot=1.; }
    let s=o_split*px*o_amount*(.15+hot); q.x=G.res.x*(1.-abs(fract(q.x/G.res.x*.5)*2.-1.)); c=vec4f(_at(_src,q-vec2f(s,0.)).r,_at(_src,q).g,_at(_src,q+vec2f(s,0.)).b,src0.a); c=vec4f(c.rgb*(1.+.25*hot*(h1(k+u32(y/3.))-.4)),c.a); }`)
/** Mosaic of true area averages: `size` design px (default 16), `gap` 0..1 dark grid between tiles, `round` 1 = discs (LED wall). */
export const pixelate = (o: Fx & { size?: Sig; gap?: Sig; round?: Sig } = {}) => pass('pixelate', 'display', o, { size: o.size ?? 16, gap: o.gap ?? 0, round: o.round ?? 0 }, /* wgsl */ `
  let z=max(1.,o_size*px); let m=G.res.xy*.5; let id=floor((xy-m)/z); var s=vec3f(0.); for(var i=0;i<36;i++){ s+=_at(_src,m+(id+(vec2f(f32(i%6),f32(i/6))+.5)/6.)*z).rgb; }
  let q=abs((xy-m)/z-id-.5); let d=mix(max(q.x,q.y),length(q),o_round); let k=select(1.,1.-smoothstep(-.5/z,.5/z,d-.5*(1.-o_gap)),o_gap+o_round>0.); c=vec4f(s/36.*k,src0.a);`)
/** Cathode tube: `curve` barrel (default 0.12), `scan` line strength (default 0.3), `mask` phosphor stripes (default 0.15), `size` design px per line (default 4), `glow` (default 0.25). */
export const crt = (o: Fx & { curve?: Sig; scan?: Sig; mask?: Sig; size?: Sig; glow?: Sig } = {}) => pass('crt', 'display', o, { curve: o.curve ?? 0.12, scan: o.scan ?? 0.3, mask: o.mask ?? 0.15, size: o.size ?? 4, glow: o.glow ?? 0.25 }, /* wgsl */ `
  let p=xy/G.res.xy*2.-1.; let q=p*(1.+o_curve*.5*p.yx*p.yx); let e=(1.-abs(q))*G.res.xy*.5; let m=(xy-xy)+(q*.5+.5)*G.res.xy; let R=26.*px; let cd=min(e,vec2f(R)); let inside=smoothstep(-1.,1.,R-length(vec2f(R)-cd))*step(0.,min(e.x,e.y)+1.);
  var s=_at(_src,m).rgb; var g=vec3f(0.); for(var i=0;i<16;i++){ g+=_at(_src,m+cs(f32(i)*2.39996)*sqrt((f32(i)+.5)/16.)*14.*px).rgb; } s+=g/16.*o_glow;
  let l=sat(_lum(s)); let h=max(o_size*px,2.); let k=o_scan*(1.-.6*l); s*=(1.-k*(.5+.5*cos(TAU*m.y/h)))*(1.+k*.4); let t=cos(TAU*(m.x/max(3.*px,3.)-vec3f(0.,1.,2.)/3.)); s*=1.+o_mask*t*min(1.,px*1.5);
  c=vec4f(s*inside*(1.-.35*dot(p*p,p*p)*.5),src0.a);`)

// ---- final -------------------------------------------------------------------------------------------------
/** Fade from and to `color` (default black): `in` / `out` seconds at the start / end (default 0.5 each). */
export const fade = (o: Fx & { in?: number; out?: number; color?: Sig<RGB> } = {}) => {
  const a = o.in ?? 0.5, b = o.out ?? 0.5
  // squared: light fades evenly to the eye
  return pass('fade', 'final', o, { k: (f: Frame) => (a > 0 ? smooth(0, a, f.t) : 1) * (b > 0 ? 1 - smooth(f.dur - b, f.dur - f.dt, f.t) : 1), 'color:3': o.color ?? [0, 0, 0] }, 'c=vec4f(mix(o_color,src0.rgb,o_k),src0.a);')
}
/** Cinema bars: `ratio` of the visible picture (default 2.39; in portrait use e.g. 0.8), `amount` 0..1 slides them in, `color`. */
export const letterbox = (o: Fx & { ratio?: Sig; amount?: Sig; color?: Sig<RGB> } = {}) => pass('letterbox', 'final', o, { ratio: o.ratio ?? 2.39, amount: o.amount ?? 1, 'color:3': o.color ?? [0, 0, 0] }, /* wgsl */ `
  let R=G.res.xy; let v=min(R,vec2f(R.y*o_ratio,R.x/o_ratio)); let b=(R-v)*.5*o_amount; let e=min(xy,R-xy)-b; let m=clamp(e+.5,vec2f(0.),vec2f(1.)); c=vec4f(mix(o_color,src0.rgb,m.x*m.y),src0.a);`)
/** Hairline frame: `inset` design px (default 36), `width` (default 1.5), `radius` of the corners (default 0), `opacity` (default 0.6), `color`, `corners` >0 draws only corner marks of that length. */
export const frameLine = (o: Fx & { inset?: Sig; width?: Sig; radius?: Sig; opacity?: Sig; color?: Sig<RGB>; corners?: Sig } = {}) => pass('frameLine', 'final', o, { inset: o.inset ?? 36, width: o.width ?? 1.5, radius: o.radius ?? 0, opacity: o.opacity ?? 0.6, 'color:3': o.color ?? [1, 1, 1], corners: o.corners ?? 0 }, /* wgsl */ `
  let h=G.res.xy*.5-o_inset*px; let p=abs(xy-G.res.xy*.5); let r=o_radius*px; let d=abs(sdRect(p,h-r)-r); let w=max(o_width*px,1.); var k=clamp(w*.5+.5-d,0.,1.); if(o_corners>0.){ k*=step(max(h.x-p.x,0.)+max(h.y-p.y,0.),o_corners*px); } c=vec4f(mix(src0.rgb,o_color,k*o_opacity),src0.a);`)
