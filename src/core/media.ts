// Pictures, videos and 3D scans that a scene brings in from files, with what is known about them: eyes, faces, spots, depth, cut-out.
// `await media('david.jpg')` works the same in the terminal and in the browser: the host only reads files and decodes pictures.
import { MoonError } from './gpu.ts'
import { ev, type Sig } from './signal.ts'
import type { Frame } from './types.ts'

export interface Pixels { width: number; height: number; /** rgba, 8 bit */ data: Uint8ClampedArray }
/** a place on the picture: fractions of its width and height, y down */
export type Spot = [number, number]
/** L and R as they appear in the picture, not the person's own */
export interface Face { box: [number, number, number, number]; eyeL: Spot; eyeR: Spot; nose: Spot; mouth: Spot; score?: number; /** the eyes were set by hand: looking again keeps them */ hand?: boolean }
/** a point followed through a video: `xy[i]` is where it is at frame `from + i` */
export interface Track { id: number; from: number; xy: Spot[]; size?: number[] }
export interface Marks { faces?: Face[]; /** named by hand: `moon look x.jpg --mark hand=.3,.8` */ points?: Record<string, Spot>; /** corners worth a tag: x, y, strength 0..1 */ spots?: [number, number, number][]; /** video: faces of every frame */ frames?: Face[][]; tracks?: Track[]; /** video: the stretch that was looked at */ clip?: { fps: number; from: number; frames: number }
  /** `--figure`: per frame x0 y0 x1 y1, centre x y, area, deepest point x y and its distance from the border; read it with `media.figure(t)` */ figure?: { fps: number; from: number; at: number[][] } }
/** where the figure is, as fractions of the picture */
export interface Figure { /** x, y, width, height */ box: [number, number, number, number]; center: Spot; /** part of the picture it covers */ area: number; /** the point farthest inside: zoom there and the figure fills the screen */ deep: Spot; /** how far the border is from `deep`, in widths of the picture */ r: number }
export interface MediaHost {
  /** for a video, `bytes` is a pack made by `packFrames` */
  read(file: string, o: MediaOpts): Promise<{ name: string; bytes: ArrayBuffer; marks?: Marks; depth?: ArrayBuffer; cut?: ArrayBuffer; pack?: boolean }>
  decode(bytes: Uint8Array): Promise<Pixels>
  /** scaled copy, averaging */ resize(p: Pixels, w: number, h: number): Pixels
}
export interface MediaOpts {
  /** longest side in pixels; bigger files are reduced. Default 3000 for a picture, 1280 for a video */ size?: number
  /** video: frames per second kept (default 30), first second and length used (default the first 20 s) */ fps?: number; from?: number; dur?: number
}
export interface Media {
  isMedia: true; file: string; kind: 'image' | 'video' | 'scan'
  width: number; height: number; /** width / height */ aspect: number
  /** 1 for a picture */ frames: number; fps: number; /** seconds, 0 for a picture */ duration: number
  marks: Marks
  /** frame 0, always at hand */ pixels: Pixels
  /** brightness = nearness; there after `moon look` */ depth?: Pixels
  /** brightness = subject, for cutting it out; there after `moon look` (videos: `moon look clip.mp4 --figure`, this is the first frame) */ cut?: Pixels
  /** video: the cut-out of frame n */ cutAt?(n: number): Promise<Pixels>
  /** frame n of a video */ frame(n: number): Promise<Pixels>
  /** frame shown at a time in seconds; videos loop */ at(t: number): number
  /** where the figure is at a time, after `moon look … --figure` */ figure(t?: number): Figure
  /** scan: triangles, three numbers per vertex, three indices per face */ positions?: Float32Array; indices?: Uint32Array
}

const hostOf = (): MediaHost => { const h = (globalThis as any).moonMedia; if (!h) throw new MoonError('media() needs the moon command or the studio'); return h }
/**
 * Bring a file into a scene: `const david = await media('david.jpg')` at the top of the file.
 * Pictures jpg png webp avif · videos mp4 mov webm gif · scans stl ply obj glb. Looked for next to the scene, then in `media/`.
 */
export async function media(file: string, o: MediaOpts = {}): Promise<Media> {
  const h = hostOf(), r = await h.read(file, o), ext = r.name.split('.').pop()!.toLowerCase(), marks = r.marks ?? {}
  const base = { isMedia: true as const, file, marks, figure: (t = 0) => figureOf(file, marks, (o.from ?? 0) + t) }, none: Pixels = { width: 1, height: 1, data: new Uint8ClampedArray(4) }
  if (/^(stl|ply|obj|glb)$/.test(ext)) return { ...base, kind: 'scan', width: 1, height: 1, aspect: 1, frames: 1, fps: 0, duration: 0, pixels: none, frame: async () => none, at: () => 0, ...parseScan(r.bytes, ext) }
  const side = async (b?: ArrayBuffer) => (b ? h.decode(new Uint8Array(b)) : undefined), depth = await side(r.depth)
  if (r.pack) {
    const v = unpackFrames(r.bytes), kept = new Map<number, Promise<Pixels>>()
    const frame = (n: number) => { const k = Math.max(0, Math.min(v.frames - 1, n | 0)); let p = kept.get(k); if (!p) { kept.set(k, (p = h.decode(v.at(k)))); if (kept.size > 6) kept.delete(kept.keys().next().value!) } return p }
    const pixels = await frame(0), C = r.cut && unpackFrames(r.cut), held = new Map<number, Promise<Pixels>>()
    // the cut-out has its own rate and its own stretch: same instant, whatever frame that is
    const cutAt = C && ((n: number) => { const k = Math.max(0, Math.min(C.frames - 1, Math.round(((o.from ?? 0) + n / v.fps - C.from) * C.fps))); let p = held.get(k); if (!p) { held.set(k, (p = h.decode(C.at(k)))); if (held.size > 6) held.delete(held.keys().next().value!) } return p }), cut = cutAt && await cutAt(0)
    return { ...base, marks: retime(marks, v.fps, o.from ?? 0, v.frames), kind: 'video', width: pixels.width, height: pixels.height, aspect: pixels.width / pixels.height, frames: v.frames, fps: v.fps, duration: v.frames / v.fps, pixels, depth, cut, cutAt, frame, at: t => { const n = Math.floor(t * v.fps + 1e-4) % v.frames; return n < 0 ? n + v.frames : n } }
  }
  const cut = await side(r.cut); let pixels = await h.decode(new Uint8Array(r.bytes)); const max = o.size ?? 3000, k = max / Math.max(pixels.width, pixels.height)
  if (k < 1) pixels = h.resize(pixels, Math.round(pixels.width * k), Math.round(pixels.height * k))
  return { ...base, kind: 'image', width: pixels.width, height: pixels.height, aspect: pixels.width / pixels.height, frames: 1, fps: 0, duration: 0, pixels, depth, cut, frame: async () => pixels, at: () => 0 }
}
/** A picture made in code: `mediaFrom({ width, height, data })` (rgba, 8 bit) goes wherever a photograph goes. `marks` as `moon look` would write them. */
export const mediaFrom = (pixels: Pixels, marks: Marks = {}, file = 'drawn'): Media => ({ isMedia: true, file, kind: 'image', width: pixels.width, height: pixels.height, aspect: pixels.width / pixels.height, frames: 1, fps: 0, duration: 0, marks, figure: () => figureOf(file, marks, 0), pixels, frame: async () => pixels, at: () => 0 })
function figureOf(file: string, m: Marks, t: number): Figure {
  const F = m.figure; if (!F?.at.length) throw new MoonError(`${file}: no figure known yet: moon look ${file} --figure`)
  const x = Math.max(0, Math.min(F.at.length - 1, (t - F.from) * F.fps)), a = F.at[Math.floor(x)], b = F.at[Math.ceil(x)], k = x % 1, v = a.map((p, i) => p + (b[i] - p) * k)
  return { box: [v[0], v[1], v[2] - v[0], v[3] - v[1]], center: [v[4], v[5]], area: v[6], deep: [v[7], v[8]], r: v[9] }
}
/** what was seen at one frame rate, read at another: a scene may ask for a different stretch than `moon look` did */
export function retime(m: Marks, fps: number, from: number, frames: number): Marks {
  const c = m.clip; if (!c || !m.frames || (c.fps === fps && c.from === from && c.frames >= frames)) return m
  const at = (n: number) => (from + n / fps - c.from) * c.fps, F = m.frames
  const tracks = m.tracks?.flatMap(t => { const xy: Spot[] = []; let first = -1; for (let n = 0; n < frames; n++) { const x = at(n) - t.from, i = Math.floor(x + 1e-6), a = t.xy[i], b = t.xy[i + 1] ?? a, k = x - i; if (!a || x > t.xy.length - 0.5) continue; if (first < 0) first = n; xy.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]) } return xy.length ? [{ id: t.id, from: first, xy }] : [] })
  return { ...m, tracks, clip: { fps, from, frames }, frames: Array.from({ length: frames }, (_, n) => F[Math.max(0, Math.min(F.length - 1, Math.round(at(n))))] ?? []) }
}
export const isMedia = (m: any): m is Media => !!m?.isMedia
/** a helpful complaint for the usual slip: media() without await */
export function wantMedia(m: any, who: string): Media { if (isMedia(m)) return m; throw new MoonError(typeof m?.then === 'function' ? `${who}: write  const x = await media('…')  — the await is missing` : `${who} needs what media() returns`) }

/** averages the pixels it covers */
export function shrink(p: Pixels, w: number, h: number): Pixels {
  const out = new Uint8ClampedArray(w * h * 4), sx = p.width / w, sy = p.height / h
  for (let y = 0; y < h; y++) { const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(p.height, Math.round((y + 1) * sy))); for (let x = 0; x < w; x++) { const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(p.width, Math.round((x + 1) * sx))); let r = 0, g = 0, b = 0, a = 0; for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { const k = (j * p.width + i) * 4; r += p.data[k]; g += p.data[k + 1]; b += p.data[k + 2]; a += p.data[k + 3] } const n = (y1 - y0) * (x1 - x0), k = (y * w + x) * 4; out[k] = r / n; out[k + 1] = g / n; out[k + 2] = b / n; out[k + 3] = a / n } }
  return { width: w, height: h, data: out }
}

// ---- a video as one block of jpegs: "MOONV1", header length, JSON {fps, at:[offsets…]}, pictures ----
export function packFrames(frames: Uint8Array[], fps: number, from = 0): Uint8Array {
  const at = [0]; for (const f of frames) at.push(at[at.length - 1] + f.length)
  const head = new TextEncoder().encode(JSON.stringify({ fps, at, ...(from ? { from } : {}) })), out = new Uint8Array(12 + head.length + at[at.length - 1])
  out.set(new TextEncoder().encode('MOONV1')); new DataView(out.buffer).setUint32(8, head.length, true); out.set(head, 12); frames.forEach((f, i) => out.set(f, 12 + head.length + at[i])); return out
}
export function unpackFrames(b: ArrayBuffer) {
  const n = new DataView(b).getUint32(8, true), { fps, at, from = 0 } = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 12, n)))
  return { fps: fps as number, from: from as number, frames: at.length - 1, at: (k: number) => new Uint8Array(b, 12 + n + at[k], at[k + 1] - at[k]) }
}

// ---- where a picture lies ----
export interface Shot {
  /**
   * What stays put. 'eyeL' 'eyeR' 'eyes' 'nose' 'mouth' 'face' are found by `moon look`: then `size` is the distance between the eyes and the head is straightened,
   * so two pictures with the same shot have their eyes in the same place. Also: the name of a point marked by hand · `[x, y]` fractions of the picture · `[[x,y],[x,y]]` two points of your own (`size` = their distance). Default: the centre.
   */
  pin?: string | Spot | [Spot, Spot]
  /** where the pin goes, stage units (short side -1..1, y up). Default [0, 0] */ at?: Sig<number[]>
  /** stage units: distance between the eyes (or the two points), else height of the picture. Default: 0.5 with eyes, else enough to `fit` */ size?: Sig
  /** multiplies size: `zoom: key([0,1],[4,8])` */ zoom?: Sig
  /** radians, counter-clockwise */ angle?: Sig
  /** without a size: 'cover' fills the frame (default), 'contain' shows everything */ fit?: 'cover' | 'contain'
  /** which face, when there are several (0 = the largest) */ who?: number
}
const FACE = ['eyeL', 'eyeR', 'eyes', 'nose', 'mouth', 'face']
/** the pin of a picture, in picture units (height 1, y up, origin top left): where, and the pair that measures size and straightens */
export function pinOf(m: Media, s: Shot, n = 0): { z: Spot; pair?: Spot } {
  const Z = (p: Spot): Spot => [p[0] * m.aspect, -p[1]], mid = (a: Spot, b: Spot): Spot => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], p = s.pin
  if (p === undefined) return { z: Z([0.5, 0.5]) }
  if (typeof p !== 'string') { if (!Array.isArray(p[0])) return { z: Z(p as Spot) }; const [a, b] = (p as [Spot, Spot]).map(Z); return { z: mid(a, b), pair: [b[0] - a[0], b[1] - a[1]] } }
  const own = m.marks.points?.[p]; if (own) return { z: Z(own) }
  if (!FACE.includes(p)) throw new MoonError(`${m.file}: no point "${p}". Known: ${[...FACE, ...Object.keys(m.marks.points ?? {})].join(' ')}. Mark one with: moon look ${m.file} --mark ${p}=0.5,0.5`)
  const F = m.marks.frames ? m.marks.frames[Math.min(n, m.marks.frames.length - 1)] : m.marks.faces, f = F?.[s.who ?? 0]
  if (!f) throw new MoonError(`${m.file}: no face${s.who ? ` number ${s.who}` : ''} known. Find it with: moon look ${m.file}   or set it: moon look ${m.file} --eyes 0.4,0.4,0.6,0.4`)
  const a = Z(f.eyeL), b = Z(f.eyeR), at = p === 'eyes' ? mid(a, b) : p === 'face' ? Z([f.box[0] + f.box[2] / 2, f.box[1] + f.box[3] / 2]) : Z(f[p as 'eyeL'])
  return { z: at, pair: [b[0] - a[0], b[1] - a[1]] }
}
/** picture → stage as `at + k·(z − pin)` with complex numbers, z in picture units */
export interface Placed { at: Spot; k: Spot; pin: Spot; /** height of the picture in stage units */ size: number }
export function placed(m: Media, s: Shot, f: Frame, n = 0): Placed {
  const { z, pair } = pinOf(m, s, n), at = ev(s.at ?? [0, 0], f) as Spot, px = f.cam?.pxScale ?? Math.min(f.stage[2] * f.W, f.stage[3] * f.H) / 2 /* params come before the camera */, w = f.stage[2] * f.W / px, h = f.stage[3] * f.H / px, fit = Math[s.fit === 'contain' ? 'min' : 'max'](w / m.aspect, h)
  const size = ev(s.size ?? (pair ? 0.5 : fit), f) * ev(s.zoom ?? 1, f), a = ev(s.angle ?? 0, f)
  if (!pair) return { at, k: [size * Math.cos(a), size * Math.sin(a)], pin: z, size }
  const d2 = pair[0] ** 2 + pair[1] ** 2 || 1e-9, c = size * Math.cos(a), q = size * Math.sin(a), d = Math.sqrt(d2) // size·e^{ia}·conj(pair)/|pair|²
  const k: Spot = [(c * pair[0] + q * pair[1]) / d / d, (q * pair[0] - c * pair[1]) / d / d]; return { at, k, pin: z, size: Math.hypot(...k) }
}
/**
 * Where things of a picture are on the frame right now, for the HUD and for forms: `const on = placeOf(david, shot, f)`,
 * `on('eyeL')` or `on([x, y])` → stage units [x, y]; `on.px('nose')` → HUD coordinates; `on.box` the face, `on.spots` every spot or tracked point with its id.
 */
export function placeOf(m: Media, s: Shot, f: Frame, t = f.t) {
  wantMedia(m, 'placeOf'); const n = m.at(t), q = placed(m, s, f, n), P = (z: Spot): Spot => { const x = z[0] - q.pin[0], y = z[1] - q.pin[1]; return [q.at[0] + q.k[0] * x - q.k[1] * y, q.at[1] + q.k[1] * x + q.k[0] * y] }
  const on = (w: string | Spot): Spot => P(typeof w === 'string' ? pinOf(m, { ...s, pin: w }, n).z : [w[0] * m.aspect, -w[1]])
  const hud = (p: Spot): Spot => [(f.cam.cx + p[0] * f.cam.pxScale) / f.px, (f.cam.cy - p[1] * f.cam.pxScale) / f.px], face = (m.marks.frames?.[n] ?? m.marks.faces)?.[s.who ?? 0]
  const spots = (): { id: number; at: Spot; px: Spot; k: number }[] => m.marks.tracks ? m.marks.tracks.flatMap(t => { const p = t.xy[n - t.from]; return p ? [{ id: t.id, at: on(p), px: hud(on(p)), k: t.size?.[n - t.from] ?? 1 }] : [] }) : (m.marks.spots ?? []).map((p, i) => ({ id: i, at: on([p[0], p[1]]), px: hud(on([p[0], p[1]])), k: p[2] }))
  const box = (): { x: number; y: number; w: number; h: number } | null => { if (!face) return null; const c = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => hud(on([face.box[0] + i * face.box[2], face.box[1] + j * face.box[3]]))), xs = c.map(p => p[0]), ys = c.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } }
  return Object.defineProperties(Object.assign(on, { px: (w: string | Spot) => hud(on(w)) }), { box: { get: box }, spots: { get: spots }, height: { get: () => q.size * f.cam.pxScale / f.px } }) as unknown as
    { (w: string | Spot): Spot; px(w: string | Spot): Spot; readonly box: ReturnType<typeof box>; readonly spots: ReturnType<typeof spots>; /** picture height in HUD units */ readonly height: number }
}

// ---- tone ----
const STILL = { t: 0, W: 1080, H: 1920, stage: [0, 0, 1, 1], cam: { pxScale: 540 } } as any as Frame
/**
 * The picture as numbers, for forms, sound and drawings of your own: `const see = toneOf(david, { pin: 'eyes', at, size })`, then `see(x, y)` → brightness 0..1 at a place of the stage
 * (0 outside the picture), `see.depth(x, y)` 0..1 near, `see.cut(x, y)` 1 on the subject. The shot must not move. `soft`: radius of what is averaged, stage units.
 */
export function toneOf(m: Media, shot: Shot = {}, o: { soft?: number } = {}) {
  wantMedia(m, 'toneOf'); const q = placed(m, shot, STILL), k2 = q.k[0] ** 2 + q.k[1] ** 2, rad = o.soft ?? 0
  const uv = (x: number, y: number): Spot => { const X = x - q.at[0], Y = y - q.at[1]; return [((X * q.k[0] + Y * q.k[1]) / k2 + q.pin[0]) / m.aspect, -((Y * q.k[0] - X * q.k[1]) / k2 + q.pin[1])] }
  const pick = (p: Pixels | undefined, f: (d: Uint8ClampedArray, i: number) => number, r: number) => (x: number, y: number) => {
    if (!p) return 1; const [u, v] = uv(x, y); if (u < 0 || v < 0 || u >= 1 || v >= 1) return 0
    const X = u * p.width - 0.5, Y = v * p.height - 0.5, n = Math.floor(r / q.size * p.height), at = (i: number, j: number) => f(p.data, (Math.max(0, Math.min(p.height - 1, j)) * p.width + Math.max(0, Math.min(p.width - 1, i))) * 4)
    if (n >= 1) { let s = 0, c = 0; const st = Math.max(1, Math.floor(n / 3)); for (let j = -n; j <= n; j += st) for (let i = -n; i <= n; i += st) { s += at(Math.round(X) + i, Math.round(Y) + j); c++ } return s / c }
    const a = Math.floor(X), b = Math.floor(Y), g = X - a, h = Y - b; return (at(a, b) * (1 - g) + at(a + 1, b) * g) * (1 - h) + (at(a, b + 1) * (1 - g) + at(a + 1, b + 1) * g) * h
  }
  return Object.assign(pick(m.pixels, luma, rad), { depth: pick(m.depth, (d, i) => (d[i] * 256 + d[i + 1]) / 65535, 0), cut: pick(m.cut, (d, i) => d[i] / 255, 0), /** stage → fractions of the picture */ uv })
}
export const luma = (d: ArrayLike<number>, i: number) => (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
/** cumulative tones of a picture (65 knots), of the face when it is known */
function tones(m: Media): Float64Array {
  const { width: w, height: h, data } = m.pixels, b = (m.marks.frames?.[0] ?? m.marks.faces)?.[0]?.box ?? [0, 0, 1, 1], hist = new Float64Array(256), c = m.cut
  const x0 = Math.max(0, Math.floor(b[0] * w)), x1 = Math.min(w, Math.ceil((b[0] + b[2]) * w)), y0 = Math.max(0, Math.floor(b[1] * h)), y1 = Math.min(h, Math.ceil((b[1] + b[3]) * h)), st = Math.max(1, Math.floor(Math.sqrt((x1 - x0) * (y1 - y0) / 2e5)))
  for (let y = y0; y < y1; y += st) for (let x = x0; x < x1; x += st) { const k = c ? c.data[(Math.floor(y / h * c.height) * c.width + Math.floor(x / w * c.width)) * 4] / 255 : 1; hist[Math.min(255, Math.round(luma(data, (y * w + x) * 4) * 255))] += k + 1e-6 }
  let s = 0; const cum = hist.map(v => (s += v)); return cum.map(v => v / s)
}
/** the curve that gives the tones of `a` the distribution of those of `b`: 64 values for luminance 0..1 */
export function toneCurve(a: Media, b: Media): Float32Array {
  const A = tones(a), B = tones(b), out = new Float32Array(64)
  for (let i = 0; i < 64; i++) { const p = A[Math.round(i / 63 * 255)]; let j = 0; while (j < 255 && B[j] < p) j++; out[i] = j / 255 }
  // gently: a flat picture pushed too hard shows its noise, so the curve never climbs steeper than 2.2 around its middle
  let m = 0; while (m < 63 && A[Math.round(m / 63 * 255)] < 0.5) m++; const s = out.slice(), top = 2.2 / 63
  for (let i = m + 1; i < 64; i++) out[i] = out[i - 1] + Math.min(top, s[i] - s[i - 1]); for (let i = m - 1; i >= 0; i--) out[i] = out[i + 1] - Math.min(top, s[i + 1] - s[i])
  const q = out.slice(); for (let i = 1; i < 63; i++) out[i] = (q[i - 1] + 2 * q[i] + q[i + 1]) / 4; return out.map(v => Math.max(0, Math.min(1, v)))
}

// ---- 3D files ----
export function parseScan(buf: ArrayBuffer, ext: string): { positions: Float32Array; indices: Uint32Array } {
  const dv = new DataView(buf), text = () => new TextDecoder().decode(buf), seq = (n: number) => Uint32Array.from({ length: n }, (_, i) => i)
  if (ext === 'stl') {
    const n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0
    if (84 + n * 50 === buf.byteLength) { const p = new Float32Array(n * 9); for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) p[i * 9 + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true); return { positions: p, indices: seq(n * 3) } }
    const v = [...text().matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].flatMap(m => [+m[1], +m[2], +m[3]]); return { positions: new Float32Array(v), indices: seq(v.length / 3) }
  }
  if (ext === 'obj') {
    const P: number[] = [], F: number[] = []
    for (const l of text().split('\n')) { const t = l.trim().split(/\s+/); if (t[0] === 'v') P.push(+t[1], +t[2], +t[3]); else if (t[0] === 'f') { const k = t.slice(1).map(s => { const j = parseInt(s); return j < 0 ? P.length / 3 + j : j - 1 }); for (let j = 1; j + 1 < k.length; j++) F.push(k[0], k[j], k[j + 1]) } }
    return { positions: new Float32Array(P), indices: new Uint32Array(F) }
  }
  if (ext === 'ply') {
    const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(8192, buf.byteLength))), end = head.indexOf('end_header'), H = head.slice(0, end).split('\n').map(l => l.trim().split(/\s+/)); let at = head.indexOf('\n', end) + 1
    const fmt = H.find(l => l[0] === 'format')?.[1], le = fmt !== 'binary_big_endian', els: { name: string; n: number; props: string[][] }[] = []; for (const l of H) if (l[0] === 'element') els.push({ name: l[1], n: +l[2], props: [] }); else if (l[0] === 'property') els[els.length - 1].props.push(l.slice(1))
    const T: Record<string, [number, (o: number) => number]> = { char: [1, o => dv.getInt8(o)], uchar: [1, o => dv.getUint8(o)], short: [2, o => dv.getInt16(o, le)], ushort: [2, o => dv.getUint16(o, le)], int: [4, o => dv.getInt32(o, le)], uint: [4, o => dv.getUint32(o, le)], float: [4, o => dv.getFloat32(o, le)], double: [8, o => dv.getFloat64(o, le)] }
    Object.assign(T, { int8: T.char, uint8: T.uchar, int16: T.short, uint16: T.ushort, int32: T.int, uint32: T.uint, float32: T.float, float64: T.double })
    const words = fmt === 'ascii' ? new TextDecoder().decode(new Uint8Array(buf, at)).split(/\s+/) : null; let w = 0
    const next = (t: string) => { if (words) return +words[w++]; const [s, g] = T[t], v = g(at); at += s; return v }
    let P = new Float32Array(0); const F: number[] = []
    for (const e of els) { if (e.name === 'vertex') P = new Float32Array(e.n * 3)
      for (let i = 0; i < e.n; i++) for (const p of e.props) { if (p[0] === 'list') { const n = next(p[1]), k = Array.from({ length: n }, () => next(p[2])); if (e.name === 'face') for (let j = 1; j + 1 < n; j++) F.push(k[0], k[j], k[j + 1]) } else { const v = next(p[0]), c = e.name === 'vertex' ? 'xyz'.indexOf(p[1]) : -1; if (c >= 0 && p[1].length === 1) P[i * 3 + c] = v } } }
    return { positions: P, indices: new Uint32Array(F) }
  }
  // glb: every triangle mesh of the scene, with the transforms of its nodes
  if (dv.getUint32(0, true) !== 0x46546c67) throw new MoonError('not a .glb file')
  const jl = dv.getUint32(12, true), J = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))), bin = 20 + jl + 8, P: number[] = [], F: number[] = []
  if (J.extensionsRequired?.some((x: string) => /draco|meshopt/i.test(x))) throw new MoonError('this .glb is compressed (Draco or meshopt): export it without compression, or as .ply or .stl')
  const read = (i: number) => { const a = J.accessors[i], v = J.bufferViews[a.bufferView], n = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as any)[a.type], [s, g] = ({ 5121: [1, (o: number) => dv.getUint8(o)], 5123: [2, (o: number) => dv.getUint16(o, true)], 5125: [4, (o: number) => dv.getUint32(o, true)], 5126: [4, (o: number) => dv.getFloat32(o, true)] } as any)[a.componentType], st = v.byteStride ?? n * s, o = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out = new Float64Array(a.count * n); for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = g(o + k * st + c * s); return out }
  const mul = (a: number[], b: number[]) => Array.from({ length: 16 }, (_, i) => { const c = i >> 2, r = i & 3; let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; return s })
  const local = (n: any): number[] => { if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0]; return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, ...t, 1] }
  const walk = (i: number, M: number[]) => { const n = J.nodes[i], m = mul(M, local(n)); if (n.mesh !== undefined) for (const p of J.meshes[n.mesh].primitives) if ((p.mode ?? 4) === 4) { const v = read(p.attributes.POSITION), b = P.length / 3; for (let k = 0; k < v.length; k += 3) for (let r = 0; r < 3; r++) P.push(m[r] * v[k] + m[4 + r] * v[k + 1] + m[8 + r] * v[k + 2] + m[12 + r]); if (p.indices !== undefined) for (const x of read(p.indices)) F.push(b + x); else for (let k = 0; k < v.length / 3; k++) F.push(b + k) } for (const c of n.children ?? []) walk(c, m) }
  for (const n of J.scenes?.[J.scene ?? 0]?.nodes ?? J.nodes.map((_: any, i: number) => i)) walk(n, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  return { positions: new Float32Array(P), indices: new Uint32Array(F) }
}
