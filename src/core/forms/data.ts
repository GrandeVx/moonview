// Forms made from data: letters, drawings, paths, clouds, meshes, bodies.
import type { Form, Gen } from '../form.ts'
import { form } from '../form.ts'
import { lib, mk, x, type X, type Base } from './util.ts'

const L = (o: Base, k: number) => `${x(o.lum ?? 1)}*${k}`
type V = [number, number, number]

/** lazily build DATA from the host canvas when the scene compiles */
const withHost = (n: number, make: (g: Gen) => Form, extra: { strands?: number } = {}): Form => { const cache = new WeakMap<object, Form>(); return mk({ n, ...extra }, g => { let f = cache.get(g.dataSink); if (!f) cache.set(g.dataSink, (f = make(g))); return g.form(f) }) }

export interface BitmapOpts extends Base {
  /** height of the drawing in world units; the width follows the aspect ratio */ size?: X
  /** extrusion thickness */ depth?: X
  /** share of samples drawn on the contours, 0..1 */ outline?: X
  /** relief: brightness pushes samples along z by this much */ relief?: X
}
/** bitmap → sample list: x,y centred with unit height, luminance·alpha, edge flag */
function pixels(data: Uint8ClampedArray, w: number, h: number, key: 'alpha' | 'light', maxN = 260000) {
  const val = (px: number, py: number) => { if (px < 0 || py < 0 || px >= w || py >= h) return 0; const i = (py * w + px) * 4; return data[i + 3] / 255 * (key === 'alpha' ? 1 : (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255) }
  const inside: number[] = [], edge: number[] = []
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const a = val(px, py); if (a < 0.02) continue
    const gx = val(px + 1, py) - val(px - 1, py), gy = val(px, py + 1) - val(px, py - 1), gr = Math.hypot(gx, gy), P = [(px + 0.5 - w / 2) / h, (h / 2 - py - 0.5) / h, a, gr]
    inside.push(...P); if (gr > 0.55) edge.push(...P)
  }
  let k = 1; while (inside.length / 4 / k > maxN) k++
  const pick = (l: number[]) => { if (k === 1) return l; const o: number[] = []; for (let i = 0; i < l.length / 4; i += k) o.push(l[i * 4], l[i * 4 + 1], l[i * 4 + 2], l[i * 4 + 3]); return o }
  const A = pick(inside), E = pick(edge.length ? edge : inside)
  return { data: new Float32Array([...A, ...E].length ? A.concat(E) : [0, 0, 0, 0]), na: Math.max(1, A.length / 4), ne: Math.max(1, E.length / 4), px: Math.sqrt(k) / h, area: A.reduce((s, v, i) => s + (i % 4 === 2 ? v : 0), 0) * k / h / h }
}
const bitmapForm = (b: ReturnType<typeof pixels>, o: BitmapOpts, label: string): Form => lib(`let ed=u.w<${x(o.outline ?? 0.25)}; let kk=select(u32(q.x*${b.na}.)%${b.na}u,${b.na}u+u32(q.x*${b.ne}.)%${b.ne}u,ed); let d=DATA[D0+min(kk,DN-1u)]; let e=(u.xy-.5)*${x(b.px)}; let zz=select((u.z-.5),select(-.5,.5,u.z<.5),!ed&&u.y<.8);
  pos=vec3f((d.xy+e)*${x(o.size ?? 1)},zz*${x(o.depth ?? 0.12)}+d.z*${x(o.relief ?? 0)}); w=${L(o, 1.5)}*select(d.z,1.,ed)*${x(Math.min(6, Math.max(0.02, b.area)))};`, { n: o.n ?? 1.5e6, data: b.data, label })

/**
 * Letters made of light. `size` = cap-to-baseline line height in world units (or `width` to fit the text to a width). `\\n` breaks lines.
 * Fonts: whatever the host knows; default the bundled 'Moon Mono' (weights 300–600).
 */
export const text = (s: string, o: BitmapOpts & { weight?: number; font?: string; /** fit to this width instead */ width?: number; tracking?: number; lineHeight?: number; align?: 'left' | 'center' | 'right' } = {}): Form => withHost(o.n ?? 1.5e6, g => {
  if (!g.host) throw new Error('forms.text needs a host canvas (Gen.host)')
  const lines = s.split('\n'), px = Math.max(48, Math.min(420, Math.round(2600 / Math.max(...lines.map(l => l.length), 1)))), lh = o.lineHeight ?? 1.1, font = `${o.weight ?? 500} ${px}px ${/[",]/.test(o.font ?? '') ? o.font : `"${o.font ?? 'Moon Mono'}"`}`, tr = (o.tracking ?? 0) * px
  const m = g.host.createCanvas(8, 8).getContext('2d'); m.font = font
  const wd = (l: string) => m.measureText(l).width + tr * Math.max(0, l.length - 1), W = Math.ceil(Math.max(...lines.map(wd), 1) + px * 0.2), H = Math.ceil(px * (1 + lh * (lines.length - 1) + 0.35)), c = g.host.createCanvas(W, H), t = c.getContext('2d')
  t.font = font; t.fillStyle = '#fff'; t.textBaseline = 'alphabetic'
  lines.forEach((l, k) => { let X0 = o.align === 'left' ? px * 0.1 : o.align === 'right' ? W - wd(l) - px * 0.1 : (W - wd(l)) / 2; const Y = px * (0.95 + k * lh); if (!tr) t.fillText(l, X0, Y); else for (const ch of l) { t.fillText(ch, X0, Y); X0 += t.measureText(ch).width + tr } })
  const b = pixels(t.getImageData(0, 0, W, H).data, W, H, 'alpha'), sc = o.width ? o.width * H / W : undefined
  return bitmapForm(b, { ...o, size: sc ?? (typeof o.size === 'string' ? `(${o.size})*${H / px}` : (o.size ?? Math.min(0.6, 1.75 * px / W)) * H / px) }, 'text')
})
/** Anything you can draw on a 2D canvas (white = light), `draw(ctx, w, h)`. */
export const drawing = (draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, o: BitmapOpts & { w?: number; h?: number } = {}): Form => withHost(o.n ?? 1.5e6, g => {
  const w = o.w ?? 640, h = o.h ?? 640, t = g.host.createCanvas(w, h).getContext('2d'); t.fillStyle = t.strokeStyle = '#fff'; t.save(); draw(t, w, h); t.restore()
  return bitmapForm(pixels(t.getImageData(0, 0, w, h).data, w, h, 'light'), { outline: 0, depth: 0, size: 1.7, ...o }, 'drawing')
})
/** A picture as light: {data,width,height} pixels, or any drawable the host canvas accepts (already loaded). Use `relief` for depth. */
export const image = (img: any, o: BitmapOpts & { /** resample to this height */ res?: number } = {}): Form => {
  if (img?.data && img.width) return bitmapForm(pixels(img.data, img.width, img.height, 'light'), { outline: 0, depth: 0, size: 1.7, ...o }, 'image')
  if (!img?.width) throw new Error('forms.image: pass a loaded image (canvas, ImageBitmap, @napi-rs/canvas Image) or {data,width,height}')
  const h = Math.min(img.height, o.res ?? 480); return drawing((c, W, H) => c.drawImage(img, 0, 0, W, H), { ...o, h, w: Math.round(h * img.width / img.height) })
}

/** Line through points [[x,y,z?]…], even speed along its length. As a curve it works with along(), skin(), ribbon(). */
export function polyline(pts: number[][] | number[][][], o: Base & { closed?: boolean; res?: number; thick?: X; strands?: number; smooth?: boolean } = {}): Form {
  const subs = (Array.isArray(pts[0]?.[0]) ? pts : [pts]) as number[][][], R = o.res ?? 4096, data = new Float32Array(R * 4)
  const segs: { a: number[]; b: number[]; l: number; s: number }[] = []; let tot = 0
  subs.forEach(s0 => {
    let s = o.closed && s0.length > 2 ? [...s0, s0[0]] : s0
    if (o.smooth && s.length > 2) { const e = (k: number) => s[Math.min(s.length - 1, Math.max(0, k))], out: number[][] = []; for (let k = 0; k < s.length - 1; k++) for (let j = 0; j < 12; j++) { const t = j / 12, [p0, p1, p2, p3] = [e(k - 1), e(k), e(k + 1), e(k + 2)]; out.push([0, 1, 2].map(c => { const [a, b, d, g] = [p0[c] ?? 0, p1[c] ?? 0, p2[c] ?? 0, p3[c] ?? 0]; return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - g) * t * t + (3 * b - a - 3 * d + g) * t ** 3) })) } out.push(s[s.length - 1]); s = out }
    for (let k = 0; k + 1 < s.length; k++) { const a = s[k], b = s[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1], (b[2] ?? 0) - (a[2] ?? 0)); if (l > 0) { segs.push({ a, b, l, s: tot }); tot += l } }
  })
  if (!segs.length) throw new Error('polyline: needs at least two different points')
  // w = 1 marks "pen up before the next entry"
  let j = 0; for (let k = 0; k < R; k++) { const d = tot * k / (R - 1); while (j < segs.length - 1 && segs[j].s + segs[j].l < d) j++; const g = segs[j], t = Math.min(1, (d - g.s) / g.l); data.set([0, 1, 2].map(c => (g.a[c] ?? 0) + ((g.b[c] ?? 0) - (g.a[c] ?? 0)) * t), k * 4); if (k) { const p = (k - 1) * 4, jump = Math.hypot(data[k * 4] - data[p], data[k * 4 + 1] - data[p + 1], data[k * 4 + 2] - data[p + 2]); if (jump > tot / (R - 1) * 1.5) data[p + 3] = 1 } }
  return lib(`let e=clamp(v,0.,1.)*${R - 1}.; let k0=min(u32(e),${R - 2}u); let A=DATA[D0+k0]; let B=DATA[D0+k0+1u]; pos=mix(A.xyz,B.xyz,select(fract(e),0.,A.w>.5))+onSphere(u.xy)*u.z*${x(o.thick ?? 0.004)}; w=${L(o, 0.05)}*${x(Math.min(8, tot))};`, { n: o.n ?? 5e5, strands: o.strands, data, label: 'polyline' })
}
/** An SVG path `d` string as a line; fitted to `size` (height/width max) and centred unless `fit:false`. */
export const svgPath = (d: string, o: Parameters<typeof polyline>[1] & { size?: number; fit?: boolean } = {}): Form => {
  const subs = parsePath(d), all = subs.flat(); if (!all.length) throw new Error('svgPath: empty path')
  const lo = [0, 1].map(c => Math.min(...all.map(p => p[c]))), hi = [0, 1].map(c => Math.max(...all.map(p => p[c]))), k = o.fit === false ? 1 : (o.size ?? 1.6) / Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-9)
  return polyline(subs.map(s => s.map(p => (o.fit === false ? [p[0], -p[1]] : [(p[0] - (lo[0] + hi[0]) / 2) * k, -(p[1] - (lo[1] + hi[1]) / 2) * k]))), o)
}
function parsePath(d: string): number[][][] {
  const tk = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? [], out: number[][][] = []; let cur: number[][] = [], i = 0, c = '', X = 0, Y = 0, sx = 0, sy = 0, cx = 0, cy = 0, prev = ''
  const num = () => Number(tk[i++]), to = (a: number, b: number) => { cur.push([a, b]); X = a; Y = b }
  const cubic = (a: number, b: number, e: number, f: number, g: number, h: number) => { const x0 = X, y0 = Y; for (let k = 1; k <= 24; k++) { const t = k / 24, m = 1 - t; cur.push([m ** 3 * x0 + 3 * m * m * t * a + 3 * m * t * t * e + t ** 3 * g, m ** 3 * y0 + 3 * m * m * t * b + 3 * m * t * t * f + t ** 3 * h]) } X = g; Y = h; cx = e; cy = f }
  while (i < tk.length) {
    if (/[a-zA-Z]/.test(tk[i])) c = tk[i++]; const U = c.toUpperCase(), r = c !== U, ox = r ? X : 0, oy = r ? Y : 0
    if (U === 'M') { if (cur.length) out.push(cur); cur = []; to(ox + num(), oy + num()); sx = X; sy = Y; c = r ? 'l' : 'L' }
    else if (U === 'L') to(ox + num(), oy + num()); else if (U === 'H') to(ox + num(), Y); else if (U === 'V') to(X, oy + num())
    else if (U === 'C') cubic(ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num())
    else if (U === 'S') { const a = 'CS'.includes(prev) ? 2 * X - cx : X, b = 'CS'.includes(prev) ? 2 * Y - cy : Y; cubic(a, b, ox + num(), oy + num(), ox + num(), oy + num()) }
    else if (U === 'Q' || U === 'T') { const a = U === 'Q' ? ox + num() : 'QT'.includes(prev) ? 2 * X - cx : X, b = U === 'Q' ? oy + num() : 'QT'.includes(prev) ? 2 * Y - cy : Y, g = ox + num(), h = oy + num(); cubic(X + (a - X) * 2 / 3, Y + (b - Y) * 2 / 3, g + (a - g) * 2 / 3, h + (b - h) * 2 / 3, g, h); cx = a; cy = b }
    else if (U === 'A') {
      let rx = Math.abs(num()), ry = Math.abs(num()); const ph = num() * Math.PI / 180, la = num(), sw = num(), ex = ox + num(), ey = oy + num(), C = Math.cos(ph), S = Math.sin(ph), dx = (X - ex) / 2, dy = (Y - ey) / 2, x1 = C * dx + S * dy, y1 = -S * dx + C * dy
      const q = Math.sqrt(Math.max(1, (x1 / (rx || 1e-9)) ** 2 + (y1 / (ry || 1e-9)) ** 2)); rx = (rx || 1e-9) * q; ry = (ry || 1e-9) * q
      const k = (la === sw ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1 || 1e-9))), a = k * rx * y1 / ry, b = -k * ry * x1 / rx, mx = C * a - S * b + (X + ex) / 2, my = S * a + C * b + (Y + ey) / 2
      const t0 = Math.atan2((y1 - b) / ry, (x1 - a) / rx); let dt = Math.atan2((-y1 - b) / ry, (-x1 - a) / rx) - t0; if (sw && dt < 0) dt += 2 * Math.PI; if (!sw && dt > 0) dt -= 2 * Math.PI
      for (let j = 1; j <= 40; j++) { const t = t0 + dt * j / 40; cur.push([mx + C * rx * Math.cos(t) - S * ry * Math.sin(t), my + S * rx * Math.cos(t) + C * ry * Math.sin(t)]) } X = ex; Y = ey
    } else if (U === 'Z') { to(sx, sy); out.push(cur); cur = [[sx, sy]] } else throw new Error(`svgPath: unknown command "${c}"`)
    prev = U
  }
  if (cur.length > 1) out.push(cur); return out.filter(s => s.length > 1)
}

/** Your own points: Float32Array of xyz (or xyzw with `stride:4`, w = light). `size` = radius of the speck each becomes. */
export function cloud(pts: Float32Array | number[], o: Base & { stride?: 3 | 4; size?: X; scale?: X } = {}): Form {
  const s = o.stride ?? 3, N = Math.floor(pts.length / s), d = new Float32Array(N * 4); for (let i = 0; i < N; i++) d.set([pts[i * s], pts[i * s + 1], pts[i * s + 2], s === 4 ? pts[i * s + 3] : 1], i * 4)
  return lib(`let d=DATA[D0+i%${N}u]; pos=(d.xyz)*${x(o.scale ?? 1)}+inBall(u.xyz)*${x(o.size ?? 0.003)}; w=d.w*${L(o, 0.35)};`, { n: o.n ?? Math.max(5e5, Math.min(4e6, N * 4)), data: d, label: 'cloud' })
}
/** Surface of a triangle mesh: OBJ text or {positions, indices}. Fitted to radius 1 unless `fit:false`. `wire` = share of samples on the edges. */
export function mesh(m: string | { positions: ArrayLike<number>; indices?: ArrayLike<number> }, o: Base & { fit?: boolean; size?: number; wire?: X } = {}): Form {
  const P: number[][] = [], F: number[][] = []
  if (typeof m === 'string') for (const l of m.split('\n')) { const t = l.trim().split(/\s+/); if (t[0] === 'v') P.push(t.slice(1, 4).map(Number)); else if (t[0] === 'f') { const k = t.slice(1).map(s => { const j = parseInt(s); return j < 0 ? P.length + j : j - 1 }); for (let j = 1; j + 1 < k.length; j++) F.push([k[0], k[j], k[j + 1]]) } }
  else { for (let k = 0; k < m.positions.length; k += 3) P.push([m.positions[k], m.positions[k + 1], m.positions[k + 2]]); const id = m.indices ?? P.map((_, k) => k); for (let k = 0; k + 2 < id.length; k += 3) F.push([id[k], id[k + 1], id[k + 2]]) }
  if (!F.length) throw new Error('mesh: no faces')
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of P) { lo = lo.map((a, c) => Math.min(a, p[c])); hi = hi.map((a, c) => Math.max(a, p[c])) }
  const mid = lo.map((a, c) => (a + hi[c]) / 2), k = o.fit === false ? 1 : (o.size ?? 0.9) * 2 / Math.max(...hi.map((a, c) => a - lo[c])), Q = P.map(p => p.map((a, c) => (o.fit === false ? a : (a - mid[c]) * k)))
  const N = F.length, d = new Float32Array(N * 12), ar = F.map(([a, b, c]) => { const e = [0, 1, 2].map(j => Q[b][j] - Q[a][j]), g = [0, 1, 2].map(j => Q[c][j] - Q[a][j]); return Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]) / 2 }), tot = ar.reduce((a, b) => a + b, 0)
  let acc = 0; F.forEach((t, j) => { acc += ar[j] / tot; t.forEach((p, c) => d.set(Q[p], j * 12 + c * 4)); d[j * 12 + 3] = acc })
  return lib(`var lo=0u; var hi=${N - 1}u; let tr=fract(q.x+u.w*.00001); while(lo<hi){ let md=(lo+hi)/2u; if(DATA[D0+md*3u].w<tr){lo=md+1u;}else{hi=md;} } var bc=u.xy; if(bc.x+bc.y>1.){bc=1.-bc;} if(u.z<${x(o.wire ?? 0.25)}){ let ed=u32(u.w*3.); if(ed==0u){bc.y=0.;} else if(ed==1u){bc.x=0.;} else {bc.y=1.-bc.x;} }
  let A=DATA[D0+lo*3u].xyz; pos=A+(DATA[D0+lo*3u+1u].xyz-A)*bc.x+(DATA[D0+lo*3u+2u].xyz-A)*bc.y; w=${L(o, 0.5)};`, { n: o.n ?? 2e6, data: d, label: 'mesh' })
}

const CAPS_SD = `fn capsSD(p:vec3f,D0:u32,N:u32,k:f32)->f32{ var d=9.; for(var j=0u;j<N;j++){ let a=DATA[D0+j*3u]; let b=DATA[D0+j*3u+1u]; let f=DATA[D0+j*3u+2u].y; let sc=vec3f(1.,1.,1./f); let pa=(p-a.xyz)*sc; let ba=(b.xyz-a.xyz)*sc; let t=sat(dot(pa,ba)/max(dot(ba,ba),1e-6)); d=smin(d,length(pa-ba*t)-mix(a.w,b.w,t),k); } return d; }
`
/** capsule: from a (radius ra) to b (radius rb), cross-section flattened along z by `flat` */
export interface Capsule { a: V; b: V; ra: number; rb: number; flat?: number }
/** Skin of a union of round cones — bodies, robots, corals. Samples hidden inside another limb are dropped, so silhouettes stay clean. `skin` 0..1: 0 = hollow, 1 = volume. `blend` melts the joints together (world units, 0 = off). */
export function capsules(list: Capsule[], o: Base & { solid?: X; blend?: X; label?: string; wire?: X; pose?: string; fns?: string } = {}): Form {
  const N = list.length, d = new Float32Array(N * 12), ar = list.map(c => { const l = Math.hypot(...c.a.map((v, k) => c.b[k] - v)); return Math.PI * (c.ra + c.rb) * (l + (c.ra + c.rb)) * (0.5 + 0.5 * (c.flat ?? 1)) }), tot = ar.reduce((a, b) => a + b, 0); let acc = 0
  list.forEach((c, j) => { acc += ar[j] / tot; d.set([...c.a, c.ra, ...c.b, c.rb, acc, c.flat ?? 1, 0, 0], j * 12) })
  return lib(`var kc=0u; let tr=q.x; for(var j=0u;j<${N}u;j++){ kc=j; if(DATA[D0+j*3u+2u].x>=tr){break;} } let A=DATA[D0+kc*3u]; let B=DATA[D0+kc*3u+1u]; let fl=DATA[D0+kc*3u+2u].y; let ax=B.xyz-A.xyz; let ln=length(ax); let M=basis(ax/max(ln,1e-5));
  let e=ln+A.w+B.w; let s=u.x*e-A.w; var c=A.xyz; var rr=A.w; var nn=vec3f(0.); let ph=TAU*select(u.y,floor(u.y*18.)/18.,u.w<${x(o.wire ?? 0)}); if(s<0.){ let z=s/A.w; nn=M*vec3f(sqrt(max(0.,1.-z*z))*cs(ph),z); } else if(s>ln){ let z=(s-ln)/B.w; c=B.xyz; rr=B.w; nn=M*vec3f(sqrt(max(0.,1.-z*z))*cs(ph),z); } else { let t=s/ln; c=mix(A.xyz,B.xyz,t); rr=mix(A.w,B.w,t); nn=M*vec3f(cs(ph),0.); }
  let sk=mix(1.,pow(u.z,.4),${x(o.solid ?? 0.25)}); var p=c+nn*rr*sk*vec3f(1.,1.,fl); w=${L(o, 0.33)};
  for(var j=0u;j<${N}u;j++){ if(j==kc){continue;} let a2=DATA[D0+j*3u]; let b2=DATA[D0+j*3u+1u]; let f2=DATA[D0+j*3u+2u].y; let sc=vec3f(1.,1.,1./f2); let pa=(p-a2.xyz)*sc; let ba=(b2.xyz-a2.xyz)*sc; let t=sat(dot(pa,ba)/max(dot(ba,ba),1e-6)); let sd=length(pa-ba*t)-mix(a2.w,b2.w,t); if(sd<-.004){ w*=${x(o.blend === undefined || o.blend !== 0 ? 0.04 : 0.12)}; if(sd<-.02){w=0.;} break; } }
  ${o.blend === 0 ? '' : `if(w>0.){ let KB=${x(o.blend ?? 0.022)}; for(var j2=0;j2<2;j2++){ let e2=.004; let k4=array<vec3f,4>(vec3f(1.,-1.,-1.),vec3f(-1.,-1.,1.),vec3f(-1.,1.,-1.),vec3f(1.,1.,1.)); var g4=vec3f(0.); var d4=0.; for(var j3=0;j3<4;j3++){ let dd=capsSD(p+k4[j3]*e2,D0,${N}u,KB); g4+=k4[j3]*dd; d4+=dd*.25; } p-=normalize(g4+1e-7)*(d4+rr*(1.-sk)); } }`}
  pos=p; ${o.pose ?? ''}`, { n: o.n ?? 1.6e6, data: d, label: o.label ?? 'capsules', fns: CAPS_SD + (o.fns ?? '') })
}
const arm = (s: number, elbow: V, wrist: V, hand: V): Capsule[] => [
  { a: [s * 0.125, 0.51, 0], b: [s * 0.178, 0.485, 0], ra: 0.05, rb: 0.05 }, { a: [s * 0.178, 0.485, 0], b: elbow, ra: 0.046, rb: 0.033 }, { a: elbow, b: [elbow[0] * 0.6 + wrist[0] * 0.4, elbow[1] * 0.6 + wrist[1] * 0.4, elbow[2] * 0.6 + wrist[2] * 0.4], ra: 0.033, rb: 0.034 }, { a: [elbow[0] * 0.6 + wrist[0] * 0.4, elbow[1] * 0.6 + wrist[1] * 0.4, elbow[2] * 0.6 + wrist[2] * 0.4], b: wrist, ra: 0.034, rb: 0.021 }, { a: wrist, b: hand, ra: 0.022, rb: 0.026, flat: 1.1 }, { a: hand, b: [hand[0] - s * 0.003, hand[1] - 0.062, hand[2] + 0.012], ra: 0.025, rb: 0.013 }]
const leg = (s: number, z = 0): Capsule[] => [
  { a: [s * 0.075, 0.03, 0], b: [s * 0.086, -0.2, 0.008 + z * 0.3], ra: 0.082, rb: 0.06 }, { a: [s * 0.086, -0.2, 0.008 + z * 0.3], b: [s * 0.088, -0.4, 0.01 + z * 0.6], ra: 0.06, rb: 0.043 }, { a: [s * 0.088, -0.4, 0.01 + z * 0.6], b: [s * 0.09, -0.53, -0.012 + z * 0.8], ra: 0.043, rb: 0.049 }, { a: [s * 0.09, -0.53, -0.012 + z * 0.8], b: [s * 0.09, -0.84, -0.012 + z], ra: 0.048, rb: 0.026 }, { a: [s * 0.09, -0.868, -0.02 + z], b: [s * 0.107, -0.885, 0.115 + z], ra: 0.03, rb: 0.02 }]
/** A standing person, 1.8 units tall, feet at y=-0.9: made of round cones with an artist's 7.5-head proportions. `pose` 'stand' | 'reach' (arms open) | 'walk'. `breathe` moves the chest with T. */
export const figure = (o: Base & { pose?: 'stand' | 'reach' | 'walk'; solid?: X; breathe?: X; size?: X; wire?: X } = {}): Form => {
  const P = o.pose ?? 'stand', c: Capsule[] = [
    { a: [0, 0.79, 0.012], b: [0, 0.725, 0.028], ra: 0.076, rb: 0.056 }, { a: [0, 0.68, 0.035], b: [0, 0.705, 0.03], ra: 0.036, rb: 0.05 }, { a: [0, 0.68, -0.002], b: [0, 0.56, -0.012], ra: 0.043, rb: 0.052 },
    { a: [0, 0.585, -0.012], b: [-0.135, 0.525, -0.004], ra: 0.05, rb: 0.045 }, { a: [0, 0.585, -0.012], b: [0.135, 0.525, -0.004], ra: 0.05, rb: 0.045 },
    { a: [-0.066, 0.45, 0.004], b: [-0.042, 0.23, 0.004], ra: 0.108, rb: 0.088, flat: 0.86 }, { a: [0.066, 0.45, 0.004], b: [0.042, 0.23, 0.004], ra: 0.108, rb: 0.088, flat: 0.86 },
    { a: [-0.042, 0.23, 0.004], b: [-0.062, 0.06, -0.004], ra: 0.088, rb: 0.096, flat: 0.92 }, { a: [0.042, 0.23, 0.004], b: [0.062, 0.06, -0.004], ra: 0.088, rb: 0.096, flat: 0.92 },
    ...(P === 'reach' ? [...arm(1, [0.43, 0.56, 0.02], [0.65, 0.69, 0.06], [0.71, 0.73, 0.07]), ...arm(-1, [-0.43, 0.56, 0.02], [-0.65, 0.69, 0.06], [-0.71, 0.73, 0.07])]
      : P === 'walk' ? [...arm(1, [0.23, 0.25, -0.1], [0.225, 0.04, -0.06], [0.22, -0.02, -0.045]), ...arm(-1, [-0.23, 0.25, 0.08], [-0.215, 0.07, 0.2], [-0.21, 0.01, 0.225])]
        : [...arm(1, [0.226, 0.235, -0.012], [0.243, 0.015, 0.03], [0.243, -0.045, 0.042]), ...arm(-1, [-0.226, 0.235, -0.012], [-0.243, 0.015, 0.03], [-0.243, -0.045, 0.042])]),
    ...leg(1, P === 'walk' ? 0.24 : 0), ...leg(-1, P === 'walk' ? -0.24 : 0)]
  return capsules(c, { n: o.n ?? 1.6e6, lum: o.lum, solid: o.solid, wire: o.wire, label: 'figure', pose: `pos.x*=1.+${x(o.breathe ?? 0.02)}*sin(T*1.5)*bump(pos.y,.42,.16); pos.z*=1.+2.*${x(o.breathe ?? 0.02)}*sin(T*1.5)*bump(pos.y,.42,.16); pos.x+=.006*sin(T*.7)*(pos.y+.9); pos*=${x(o.size ?? 1)};` })
}
/** An open right hand, palm towards the camera, fingers up. `spread` opens the fingers, `curl` 0..1 closes them (numbers: fixed at compile time). */
export const hand = (o: Base & { spread?: number; curl?: number; solid?: X; size?: X; wire?: X } = {}): Form => {
  const sp = o.spread ?? 1, cu = o.curl ?? 0.12, c: Capsule[] = [
    { a: [-0.13, -0.42, 0], b: [-0.195, 0.05, 0], ra: 0.12, rb: 0.095, flat: 0.7 }, { a: [-0.02, -0.44, 0], b: [-0.045, 0.09, 0], ra: 0.13, rb: 0.1, flat: 0.7 }, { a: [0.08, -0.43, 0], b: [0.105, 0.07, 0], ra: 0.12, rb: 0.095, flat: 0.7 }, { a: [0.13, -0.42, 0], b: [0.215, 0, 0], ra: 0.11, rb: 0.085, flat: 0.7 },
    { a: [0, -0.5, -0.01], b: [0, -0.95, -0.03], ra: 0.15, rb: 0.155, flat: 0.72 }]
  const finger = (x0: number, y0: number, an: number, ls: number[], r: number, bend = cu) => { let p: V = [x0, y0, 0], el = 0; ls.forEach((l, k) => { el += bend * (0.6 + 0.5 * k) * 1.35; const d: V = [Math.sin(an) * Math.cos(el), Math.cos(an) * Math.cos(el), Math.sin(el)], b: V = [p[0] + d[0] * l, p[1] + d[1] * l, p[2] + d[2] * l]; c.push({ a: p, b, ra: r * (1 - k * 0.12), rb: r * (0.9 - k * 0.12) }); p = b }) }
  finger(-0.2, 0.08, -0.17 * sp, [0.29, 0.19, 0.135], 0.066); finger(-0.055, 0.13, -0.03 * sp, [0.33, 0.215, 0.145], 0.069); finger(0.095, 0.1, 0.1 * sp, [0.305, 0.2, 0.14], 0.065); finger(0.215, 0.02, 0.27 * sp, [0.235, 0.145, 0.115], 0.056)
  c.push({ a: [-0.1, -0.4, 0.02], b: [-0.29, -0.2, 0.05], ra: 0.115, rb: 0.085, flat: 0.8 }); finger(-0.29, -0.2, -0.62 - 0.1 * sp, [0.21, 0.165], 0.074, cu * 0.5)
  return capsules(c, { n: o.n ?? 1.8e6, lum: o.lum, solid: o.solid, wire: o.wire, label: 'hand', pose: `pos=(pos+vec3f(0.,.08,0.))*${x(o.size ?? 1)};` })
}
void form
