// Pictures and videos as layers: laid by what is in them (an eye, a face, two points), turned one into the other, black and white or not.
import type { Ctx } from './engine.ts'
import type { Frame, LayerBase, LayerDef, RGB } from './types.ts'
import { MoonError, src } from './gpu.ts'
import { ev, clamp, type Sig } from './signal.ts'
import { placed, toneCurve, wantMedia, type Media, type Pixels, type Shot } from './media.ts'

/** how each colour weighs in black and white, as with a coloured glass before the lens: red turns skin to marble, blue makes it weathered */
export const FILTERS: Record<string, RGB> = { none: [0.299, 0.587, 0.114], red: [0.95, 0.15, -0.1], orange: [0.62, 0.42, -0.04], green: [0.1, 0.85, 0.05], blue: [0.05, 0.2, 0.75] }
export interface PictureOpts extends Shot, LayerBase {
  /** 0 colour … 1 black and white */ bw?: Sig
  /** glass before the lens for `bw`: 'none' 'red' 'orange' 'green' 'blue' or weights [r, g, b] */ filter?: keyof typeof FILTERS | RGB
  /** take the tones of another picture: the same share of darks, mids and lights. What makes skin and marble look lit by one lamp */ like?: Media
  /** how much of `like`, 0..1 */ likeness?: Sig
  /** tones that become black and white, default [0, 1] */ levels?: Sig<[number, number]>
  /** S curve, 1 = as it is */ contrast?: Sig
  /** brightness, 1 = as it is */ gain?: Sig
  tint?: Sig<RGB>
  /** only the subject, without the background. Needs `moon look` */ cut?: boolean
  /** a look around the picture, as if it had depth: [x, y] in fractions of its height, ±0.03 is a lot. Needs `moon look` */ tilt?: Sig<[number, number]>
  /** soft borders, design px */ feather?: Sig
  /** second of a video; default the time of the scene. Loops */ time?: Sig
}
/** how a picture arrives over the one before */
export interface Arrival {
  /**
   * 'fade' · 'iris' opens from the pin · 'wipe' a straight edge (`dir`; stop it half way for half and half) · 'luma' lights first · 'shade' darks first · 'noise' · 'blocks' · 'lines' · 'depth' nearest first
   * · or WGSL that writes m (0 = a … 1 = b) or the colour c itself; in scope a b (vec4f, as displayed) k p (stage units) at soft T P.*
   */
  trans?: string
  /** width of the edge, 0..1 (default 0.15) */ soft?: Sig
  /** wipe: direction of travel, radians (default 0 = to the right) */ dir?: Sig
  /** size of blocks and lines, stage units (default 0.12) */ grain?: Sig
}
export interface PicturesOpts extends PictureOpts, Arrival {
  /** which picture: 0 the first, 1 the second, 1.4 on the way from the second to the third. Default: evenly through the scene */ k?: Sig
  /** WGSL, edits p (stage units) before the picture is read: ripples, slices, zooms */ warp?: string
  /** WGSL, edits c (vec4f, as displayed 0..1) after all the rest; also p, T, P.* */ shade?: string
  fns?: string
  /** 1 = lies on the plane z = 0 of the 3D scene and obeys the camera, exactly under forms.picture */ world?: boolean
}
/** one of the pictures, alone or with options of its own over the common ones: also its own way of arriving */
export type PictureItem = Media | ({ src: Media } & PictureOpts & Arrival)

const TRANS: Record<string, string> = {
  fade: 'm=k;', iris: 'let R=k*(2.8+soft); m=1.-smoothstep(R-soft-1e-4,R,length(p-at));',
  wipe: 'let dv=cs(dir); let ext=abs(dv.x)*G.res.x/G.res.y*select(1.,G.res.y/G.res.x,G.res.x<G.res.y)+abs(dv.y)*max(1.,G.res.y/G.res.x); let e=mix(-ext-soft,ext+soft,k); m=1.-smoothstep(e-soft*.5-1e-4,e+soft*.5,dot(p,dv));',
  luma: 'let th=1.-_lm(b.rgb); m=smoothstep(th,th+soft+1e-4,k*(1.+soft));', shade: 'let th=_lm(a.rgb); m=smoothstep(th,th+soft+1e-4,k*(1.+soft));',
  noise: 'let th=sat(.5+1.1*fbm(vec3f(p/max(grain,.001)*.25,3.),5)); m=smoothstep(th,th+soft+1e-4,k*(1.+soft));',
  blocks: 'let th=hash2(p/max(grain,.001)+400.); m=smoothstep(th,th+soft+1e-4,k*(1.+soft));', lines: 'let th=hash2(vec2f(7.,p.y/max(grain,.001)+400.)); m=smoothstep(th,th+soft+1e-4,k*(1.+soft));',
  depth: 'let th=1.-db; m=smoothstep(th,th+soft+1e-4,k*(1.+soft));',
}
const N = 23 // vec4 per picture

/** A picture or a video. */
export const picture = (m: Media, o: Omit<PicturesOpts, 'k' | 'trans'> = {}): LayerDef => pictures([m], o)
/** Several pictures or videos, each turning into the next: with the same `pin` the eyes stay where they are while the face around them changes. */
export function pictures(list: PictureItem[], o: PicturesOpts = {}): LayerDef {
  const items = list.map(x => { const own = (x as any)?.src ? (x as { src: Media } & PictureOpts) : { src: x as Media }; return { ...o, ...own, src: wantMedia(own.src, 'picture') } }) as ({ src: Media } & PictureOpts & Arrival)[]
  if (!items.length) throw new MoonError('pictures: the list is empty')
  for (const i of items) { if (i.src.kind === 'scan') throw new MoonError(`${i.src.file} is a 3D scan: use forms.mesh`); if (i.cut && !i.src.cut) throw new MoonError(`${i.src.file} has no cut-out yet: moon look ${i.src.file}`); if (i.filter !== undefined && typeof i.filter === 'string' && !FILTERS[i.filter]) throw new MoonError(`filter "${i.filter}": ${Object.keys(FILTERS).join(', ')} or [r, g, b]`) }
  const kinds = [...new Set(items.slice(1).map(i => i.trans ?? 'fade'))]; for (const kind of kinds) if (/^\w+$/.test(kind) && !TRANS[kind]) throw new MoonError(`trans "${kind}": ${Object.keys(TRANS).join(', ')} or WGSL`)
  return { kind: 'picture', blend: 'over', name: o.name, opacity: o.opacity, when: o.when, fade: o.fade, hidden: o.hidden, post: o.post, ...(o.blend ? { blend: o.blend } : {}), async create(ctx: Ctx) {
    const { gpu } = ctx, label = o.name ?? 'picture', two = items.length > 1
    const mip = await gpu.raster('picture.mip', [{ name: 't', as: 'tex' }], 'fn fs(xy:vec2f,uv:vec2f)->vec4f{ return textureSampleLevel(t,LIN,uv,0.); }', 'rgba8unorm')
    const prog = await gpu.raster(label, [{ name: 'U', as: `uniform:array<vec4f,${3 + 2 * N}>` }, ...['A', 'Ad', 'B', 'Bd'].map(name => ({ name, as: 'tex' }))], /* wgsl */ `
fn _lm(c:vec3f)->f32{ return dot(c,vec3f(.299,.587,.114)); }
// depth comes in two bytes: red counts, green divides. Mixed after decoding, a half-way green would lie
fn _dep(t:texture_2d<f32>,uv:vec2f)->f32{ let R=vec2i(textureDimensions(t,0)); let p=uv*vec2f(R)-.5; let i=vec2i(floor(p)); let f=p-floor(p); let g=vec2f(65280.,255.)/65535.; let e=R-1; let O=vec2i(0);
  return mix(mix(dot(textureLoad(t,clamp(i,O,e),0).rg,g),dot(textureLoad(t,clamp(i+vec2i(1,0),O,e),0).rg,g),f.x),mix(dot(textureLoad(t,clamp(i+vec2i(0,1),O,e),0).rg,g),dot(textureLoad(t,clamp(i+1,O,e),0).rg,g),f.x),f.y); }
fn _cub(tx:texture_2d<f32>,uv:vec2f)->vec4f{ let R=vec2f(textureDimensions(tx,0)); let xy=uv*R; let b=floor(xy-.5)+.5; let f=xy-b;
  let w0=f*(-.5+f*(1.-.5*f)); let w1=1.+f*f*(-2.5+1.5*f); let w2=f*(.5+f*(2.-1.5*f)); let w3=f*f*(-.5+.5*f); let w12=w1+w2; let p0=(b-1.)/R; let p3=(b+2.)/R; let p=(b+w2/w12)/R;
  let s=textureSampleLevel(tx,LIN,vec2f(p.x,p0.y),0.)*w12.x*w0.y+textureSampleLevel(tx,LIN,vec2f(p0.x,p.y),0.)*w0.x*w12.y+textureSampleLevel(tx,LIN,p,0.)*w12.x*w12.y+textureSampleLevel(tx,LIN,vec2f(p3.x,p.y),0.)*w3.x*w12.y+textureSampleLevel(tx,LIN,vec2f(p.x,p3.y),0.)*w12.x*w3.y;
  return clamp(s/(w12.x*w0.y+w0.x*w12.y+w12.x*w12.y+w3.x*w12.y+w12.x*w3.y),vec4f(0.),vec4f(1.)); }
struct _S{c:vec4f,d:f32};
fn _pic(tx:texture_2d<f32>,dt:texture_2d<f32>,o:i32,p:vec2f,s:f32)->_S{
  let k=mix(U[o],U[o+1],s); let i2=U[o+2]; let i3=U[o+3]; let i4=U[o+4]; let i5=U[o+5]; let i6=U[o+6];
  let q=cmul(p-k.zw,k.xy)+i2.xy; var uv=vec2f(q.x/i2.z,-q.y); let base=uv;
  if(any(i6.xy!=vec2f(0.))){ for(var j=0;j<6;j++){ uv=base+(_dep(dt,uv)-.5)*i6.xy/vec2f(i2.z,1.); } }
  let e=min(uv,1.-uv)*vec2f(i2.z,1.)/max(length(k.xy),1e-9); let m=smoothstep(0.,max(i6.z,1e-5),min(e.x,e.y));
  if(m<=0.){ return _S(vec4f(0.),0.); }
  var c=_cub(tx,uv); if(i2.w>.02){ c=mix(c,textureSampleLevel(tx,LIN,uv,i2.w),sat(i2.w*2.)); } let al=mix(1.,c.a,i6.w)*m;
  let l0=max(dot(c.rgb,i4.xyz),0.); var r=mix(c.rgb,vec3f(l0),i3.x);
  if(i3.w>0.){ let l=clamp(_lm(r),0.,1.); let x=l*63.; let i=i32(x); let a=U[o+7+i/4][i%4]; let j=min(i+1,63); let b=U[o+7+j/4][j%4]; r*=mix(1.,mix(a,b,fract(x))/max(l,.004),i3.w); }
  r=clamp((r-i4.w)/max(i5.w-i4.w,1e-3),vec3f(0.),vec3f(1.))*i3.y; let z=clamp(r,vec3f(0.),vec3f(1.)); r=mix(z,z*z*(3.-2.*z),i3.z-1.);
  return _S(vec4f(max(r,vec3f(0.))*i5.xyz,al),_dep(dt,uv)); }
fn _light(c:vec3f)->vec3f{ let y=pow(clamp(c,vec3f(0.),vec3f(.997)),vec3f(1./U[1].y)); let e=max(U[1].x,1e-4); if(U[1].z<.5){return -log(1.-y)/e;} if(U[1].z<1.5){return (exp2(y*8.)-1.)/255./e;} return y/e; }
${o.fns ? src(`${label}.fns`, o.fns) : ''}
fn _one(xy:vec2f,s:f32)->vec4f{ var p=stageUV(xy);
  ${o.world ? 'let ry=camRay(xy); if(abs(ry.d.z)<1e-5){return vec4f(0.);} let hit=-ry.o.z/ry.d.z; if(hit<=0.){return vec4f(0.);} p=(ry.o+ry.d*hit).xy;' : ''}
  ${o.warp ? `{${src(`${label}.warp`, o.warp)}}` : ''}
  let k=U[0].x; let soft=U[0].y; let dir=U[0].z; let grain=U[0].w; let at=U[3].zw;
  let sa=_pic(A,Ad,3,p,s); var c=sa.c;
  ${two ? `if(k>0.){ let sb=_pic(B,Bd,${3 + N},p,s); let a=sa.c; let b=sb.c; let da=sa.d; let db=sb.d; var m=k; let was=c; ${kinds.map((x, i) => `${i ? 'else ' : ''}if(i32(U[2].y)==${i}){ ${TRANS[x] ?? src(`${label}.trans`, x)}\n}`).join(' ')}
  if(all(c==was)){ m=sat(m); let al=mix(a.a,b.a,m); c=vec4f(mix(a.rgb*a.a,b.rgb*b.a,m)/max(al,1e-4),al); } }` : ''}
  ${o.shade ? `{${src(`${label}.shade`, o.shade)}}` : ''}
  return vec4f(_light(c.rgb)*c.a,c.a); }
fn fs(xy:vec2f,uv:vec2f)->vec4f{ begin(.5); let n=i32(U[2].x); if(n<=1){return _one(xy,.5);} let id=u32(xy.x)+u32(xy.y)*8192u; let r=h1(id^(u32(G.misc.x)*7919u)); var c=vec4f(0.); for(var i=0;i<n;i++){ let s=(f32(i)+r)/f32(n); begin(s); c+=_one(xy,s); } return c/f32(n); }`)
    // textures: one per picture used, made when first shown; videos refresh theirs
    interface Tex { tex: GPUTexture; dep: GPUTexture; n: number; mips: number }
    const kept = new Map<number, Tex>(), flat = gpu.tex(1, 1, 'rgba8unorm', 'flat'); gpu.dev.queue.writeTexture({ texture: flat }, new Uint8Array([128, 128, 128, 255]), { bytesPerRow: 4 }, [1, 1])
    const put = (t: GPUTexture, p: Pixels) => gpu.dev.queue.writeTexture({ texture: t }, p.data as any, { bytesPerRow: p.width * 4 }, [p.width, p.height])
    const curves = items.map(i => (i.like ? toneCurve(i.src, wantMedia(i.like, 'like')) : null))
    /** colour with the cut-out in alpha */
    const ink = (p: Pixels, c?: Pixels): Pixels => { if (!c) return p; const d = new Uint8ClampedArray(p.data); for (let y = 0; y < p.height; y++) { const Y = Math.min(c.height - 1, (y + 0.5) / p.height * c.height - 0.5), y0 = Math.max(0, Math.floor(Y)), y1 = Math.min(c.height - 1, y0 + 1), fy = Math.max(0, Y - y0); for (let x = 0; x < p.width; x++) { const X = Math.min(c.width - 1, (x + 0.5) / p.width * c.width - 0.5), x0 = Math.max(0, Math.floor(X)), x1 = Math.min(c.width - 1, x0 + 1), fx = Math.max(0, X - x0), g = (u: number, v: number) => c.data[(v * c.width + u) * 4]; d[(y * p.width + x) * 4 + 3] = (g(x0, y0) * (1 - fx) + g(x1, y0) * fx) * (1 - fy) + (g(x0, y1) * (1 - fx) + g(x1, y1) * fx) * fy } } return { ...p, data: d } }
    async function show(i: number, n: number): Promise<Tex> {
      const m = items[i].src; let t = kept.get(i)
      if (!t) { const mips = Math.floor(Math.log2(Math.max(m.width, m.height))) + 1, dep = m.depth ? gpu.tex(m.depth.width, m.depth.height, 'rgba8unorm', `${m.file}.depth`) : flat; if (m.depth) put(dep, m.depth); kept.set(i, (t = { tex: gpu.tex(m.width, m.height, 'rgba8unorm', m.file, mips), dep, n: -1, mips })) }
      if (t.n !== n) {
        put(t.tex, items[i].cut ? ink(await m.frame(n), m.cutAt ? await m.cutAt(n) : m.cut) : await m.frame(n)); t.n = n; const v = (l: number) => t!.tex.createView({ baseMipLevel: l, mipLevelCount: 1 })
        for (let l = 1; l < t.mips; l++) mip.draw(ctx.enc, mip.bind(v(l - 1)), v(l)); if (m.kind === 'video') void m.frame((n + 1) % m.frames)
      }
      return t
    }
    const U = gpu.uniform((3 + 2 * N) * 16, label), data = new Float32Array((3 + 2 * N) * 4)
    return {
      async render(_e, f, target) {
        const K = clamp(ev(o.k ?? f.p * (items.length - 1), f), 0, items.length - 1), i = Math.min(items.length - 1, Math.floor(K + 1e-6)), j = Math.min(items.length - 1, i + 1), k = i === j ? 0 : Math.max(0, K - i), g = ctx.shutter > 0 ? f.at(f.t + ctx.shutter) : f
        let far = 0
        const lay = (x: number, at: number) => {
          const it = items[x], m = it.src, n = m.at(ev(it.time ?? f.t, f)), a = placed(m, it, f, n), b = placed(m, it, g, n), inv = (p: typeof a) => { const d = p.k[0] ** 2 + p.k[1] ** 2 || 1e-12; return [p.k[0] / d, -p.k[1] / d, p.at[0], p.at[1]] }, A = inv(a), B = inv(b)
          for (const [X, Y] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) { const z = (v: number[]) => [(X - v[2]) * v[0] - (Y - v[3]) * v[1], (X - v[2]) * v[1] + (Y - v[3]) * v[0]], p = z(A), q = z(B); far = Math.max(far, Math.hypot(p[0] - q[0], p[1] - q[1]) * a.size * f.cam.pxScale) }
          const w = it.filter === undefined ? FILTERS.none : typeof it.filter === 'string' ? FILTERS[it.filter] : it.filter, lv = ev(it.levels ?? [0, 1], f), tilt = m.depth ? ev(it.tilt ?? [0, 0], f) : [0, 0]
          data.set([...A, ...B, ...a.pin, m.aspect, Math.max(0, Math.log2(m.height / (a.size * f.cam.pxScale))), ev(it.bw ?? 0, f), ev(it.gain ?? 1, f), ev(it.contrast ?? 1, f), curves[x] ? ev(it.likeness ?? 1, f) : 0, ...w, lv[0], ...(ev(it.tint ?? [1, 1, 1], f) as RGB), lv[1], ...tilt, ev(it.feather ?? 0, f) * f.px / f.cam.pxScale, it.cut ? 1 : 0], at * 4)
          if (curves[x]) data.set(curves[x]!, (at + 7) * 4); return n
        }
        const na = lay(i, 3), nb = k > 0 ? lay(j, 3 + N) : 0, L = ctx.look(f)
        const to = items[j]; data.set([k, ev(to.soft ?? 0.15, f), ev(to.dir ?? 0, f), ev(to.grain ?? 0.12, f), L.exposure, L.gamma, L.curve, 0, far > 1.2 ? Math.min(24, Math.ceil(far / 1.5) + 2) : 1, Math.max(0, kinds.indexOf(to.trans ?? 'fade')), 0, 0]); gpu.write(U, data)
        const a = await show(i, na), b = k > 0 ? await show(j, nb) : a
        prog.draw(ctx.enc, prog.bind(U, a.tex, a.dep, b.tex, b.dep), target)
        for (const x of kept.keys()) if (Math.abs(x - i) > 2) { const t = kept.get(x)!; ctx.retire(t.tex); if (t.dep !== flat) ctx.retire(t.dep); kept.delete(x) } // long albums do not fill the memory
      },
      dispose() { for (const t of kept.values()) { t.tex.destroy(); if (t.dep !== flat) t.dep.destroy() } flat.destroy(); U.destroy() },
    }
  } }
}
