// `moon look`: finds out what is in a picture (faces and eyes, depth, subject, corners) or a video (faces frame by frame, points that move).
// Everything runs on this machine; the first time it fetches the program that runs the models (onnxruntime) and the models themselves into .moon/vision.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { pipeline } from 'node:stream/promises'
import { Readable, Transform } from 'node:stream'
import { promisify } from 'node:util'
import { createCanvas } from '@napi-rs/canvas'
import { MoonError, packFrames, type Face, type Marks, type Media, type Pixels, type Spot, type Track } from '../core/index.ts'
import { dirs } from './home.ts'
import { unpackFrames } from '../core/media.ts'
import { decode, kindOf, lookFile, marksOf, packVideo, resize, saveMarks } from './media.ts'

const HF = (repo: string, rev: string, file: string) => `https://huggingface.co/${repo}/resolve/${rev}/${file}`
export const MODELS = {
  face: { about: 'YuNet, MIT', url: HF('opencv/face_detection_yunet', '3cc26e7f1014a5ee5d74a42acee58bafc9d0a310', 'face_detection_yunet_2023mar.onnx'), mb: 0.2, sha: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4' },
  depth: { about: 'Depth Anything V2 Small, Apache-2.0', url: HF('onnx-community/depth-anything-v2-small', '4472b7362082ad9968fee890ca0f1e5aca36b93d', 'onnx/model_fp16.onnx'), mb: 50, sha: '2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04' },
  figure: { about: 'ORMBG, Apache-2.0', url: HF('onnx-community/ormbg-ONNX', '034e2d884afbab897e10e78fc5bb566b29533fd6', 'onnx/model_fp16.onnx'), mb: 88, sha: '06e4236d2c2fae771f56b6e4723b6ed870a554b661ea4da4a74f650bbd53cf57' },
  cut: { about: 'BiRefNet lite, MIT', url: HF('onnx-community/BiRefNet_lite-ONNX', 'de15b22ba131738a16dff04aab8bdf8dc32e3ac1', 'onnx/model_fp16.onnx'), mb: 115, sha: 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402' },
}
type Model = keyof typeof MODELS
const RUNTIME = 'onnxruntime-node@1.31.1', dir = () => path.join(dirs().state, 'vision')
const say = (s: string) => console.error(s)

let ort: any
async function runtime() {
  if (ort) return ort
  const d = dir(), req = () => createRequire(path.join(d, 'x.js'))('onnxruntime-node')
  try { return (ort = req()) } catch {}
  fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'package.json'), '{"private":true}\n'); say(`first time: fetching ${RUNTIME} into ${d}`)
  try { await promisify(execFile)('npm', ['install', RUNTIME, '--no-audit', '--no-fund', '--loglevel', 'error'], { cwd: d }) } catch (e: any) { throw new MoonError(`could not install ${RUNTIME}: ${(e.stderr || e.message).trim().split('\n')[0]}`) }
  return (ort = req())
}
async function modelFile(k: Model) {
  const m = MODELS[k], p = path.join(dir(), `${k}-${m.sha.slice(0, 8)}.onnx`); if (fs.existsSync(p)) return p
  say(`first time: fetching ${m.about} (${m.mb} MB)`); fs.mkdirSync(dir(), { recursive: true })
  const r = await fetch(m.url).catch(e => { throw new MoonError(`could not fetch ${m.about}: ${e.cause?.message ?? e.message}`) }); if (!r.ok || !r.body) throw new MoonError(`could not fetch ${m.about}: ${r.status}`)
  const tmp = `${p}.${process.pid}.part`, h = createHash('sha256')
  try { await pipeline(Readable.fromWeb(r.body as any), new Transform({ transform(c, _e, ok) { h.update(c); ok(null, c) } }), fs.createWriteStream(tmp)); if (h.digest('hex') !== m.sha) throw new MoonError(`${m.about}: the file that arrived is not the expected one`); fs.renameSync(tmp, p) } finally { fs.rmSync(tmp, { force: true }) }
  return p
}
const sessions = new Map<Model, Promise<any>>()
const model = (k: Model) => { let s = sessions.get(k); if (!s) sessions.set(k, (s = (async () => { const o = await runtime(); const f = await modelFile(k), set = { logSeverityLevel: 3, graphOptimizationLevel: 'all' }
  if (k === 'figure') try { return await o.InferenceSession.create(f, { ...set, executionProviders: ['webgpu'] }) } catch { say('no GPU for the figure: on the processor, about a second per picture') } // a video has hundreds of them
  return o.InferenceSession.create(f, set) })())); return s }
const tensor = (d: Float32Array, dims: number[]) => new ort.Tensor('float32', d, dims)

// ---- faces ----
interface Box { s: number; x: number; y: number; w: number; h: number; k: number[] }
/** one pass over a region of the picture, laid into the 640×640 the model wants */
async function detect(p: Pixels, x0: number, y0: number, side: number, min = 0.55): Promise<Box[]> {
  const S = 640, s = await model('face'), d = new Float32Array(3 * S * S), f = side / S, x1 = Math.max(0, Math.floor(x0)), y1 = Math.max(0, Math.floor(y0)), x2 = Math.min(p.width, Math.ceil(x0 + side)), y2 = Math.min(p.height, Math.ceil(y0 + side)), w = Math.max(1, Math.round((x2 - x1) / f)), h = Math.max(1, Math.round((y2 - y1) / f)), ox = Math.round((x1 - x0) / f), oy = Math.round((y1 - y0) / f)
  const sx = (x2 - x1) / w, sy = (y2 - y1) / h;
  for (let y = 0; y < h && y + oy < S; y++) for (let x = 0; x < w && x + ox < S; x++) { // average over what falls in each cell, at most 6×6 taps
    const X = x1 + x * sx, Y = y1 + y * sy, n = Math.min(6, Math.max(1, Math.round(sx))); let r = 0, g = 0, b = 0
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (Math.min(p.height - 1, Math.floor(Y + (j + 0.5) / n * sy)) * p.width + Math.min(p.width - 1, Math.floor(X + (i + 0.5) / n * sx))) * 4; r += p.data[k]; g += p.data[k + 1]; b += p.data[k + 2] }
    const o = (y + oy) * S + x + ox, c = 1 / n / n; d[o] = b * c; d[S * S + o] = g * c; d[2 * S * S + o] = r * c
  }
  const out = await s.run({ [s.inputNames[0]]: tensor(d, [1, 3, S, S]) }), hits: Box[] = []
  for (const st of [8, 16, 32]) { const n = S / st, cls = out[`cls_${st}`].data, obj = out[`obj_${st}`].data, bb = out[`bbox_${st}`].data, kp = out[`kps_${st}`].data
    for (let i = 0; i < n * n; i++) { const sc = Math.sqrt(Math.max(0, cls[i]) * Math.max(0, obj[i])); if (sc < min) continue; const c = i % n, r = (i / n) | 0, W = Math.exp(bb[i * 4 + 2]) * st, H = Math.exp(bb[i * 4 + 3]) * st, X = (c + bb[i * 4]) * st - W / 2, Y = (r + bb[i * 4 + 1]) * st - H / 2
      hits.push({ s: sc, x: x0 + X * f, y: y0 + Y * f, w: W * f, h: H * f, k: Array.from({ length: 10 }, (_, j) => (j % 2 ? y0 + (kp[i * 10 + j] + r) * st * f : x0 + (kp[i * 10 + j] + c) * st * f)) }) } }
  return nms(hits)
}
const iou = (a: Box, b: Box) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y), i = Math.max(0, w) * Math.max(0, h); return i / (a.w * a.h + b.w * b.h - i) }
const nms = (l: Box[]) => { const out: Box[] = []; for (const b of l.sort((a, b) => b.s - a.s)) if (!out.some(o => iou(o, b) > 0.3)) out.push(b); return out }
/** L and R as seen, straightened whatever way the head leans */
const faceOf = (b: Box, w: number, h: number): Face => { const P = (i: number): Spot => [b.k[i * 2] / w, b.k[i * 2 + 1] / h], [a, c] = [P(0), P(1)], [l, r] = a[0] <= c[0] ? [a, c] : [c, a], m = [P(3), P(4)]; return { box: [b.x / w, b.y / h, b.w / w, b.h / h], eyeL: l, eyeR: r, nose: P(2), mouth: [(m[0][0] + m[1][0]) / 2, (m[0][1] + m[1][1]) / 2], score: +b.s.toFixed(3) } }
/** `fast`: one pass, for the frames of a video */
export async function faces(p: Pixels, fast = false): Promise<Face[]> {
  const L = Math.max(p.width, p.height), all: Box[] = []
  // the model knows faces of 10-300 px out of 640: a portrait that fills the picture has to be shown from further away
  for (const k of fast ? [1.25] : [1.05, 1.8, 3]) { const side = L * k; all.push(...await detect(p, (p.width - side) / 2, (p.height - side) / 2, side)) }
  let found = nms(all)
  if (!fast) { // looks again from close by, from three distances: the middle one of the answers is steadier than any of them
    const mid = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1], fine: Box[] = []
    for (const b of found) { const near: Box[] = []; for (const q of [2, 2.7, 3.6]) { const side = Math.max(b.w, b.h) * q, c = (await detect(p, b.x + b.w / 2 - side / 2, b.y + b.h / 2 - side / 2, side, 0.4)).find(c => iou(c, b) > 0.3); if (c) near.push(c) }
      const m = (g: (b: Box) => number) => mid(near.map(g)); fine.push(near.length ? { s: Math.max(b.s, ...near.map(n => n.s)), x: m(n => n.x), y: m(n => n.y), w: m(n => n.w), h: m(n => n.h), k: b.k.map((_, i) => m(n => n.k[i])) } : b) }
    found = fine
  }
  return found.sort((a, b) => b.w * b.h - a.w * a.h).map(b => faceOf(b, p.width, p.height))
}

// ---- depth and subject ----
const chw = (p: Pixels) => { const n = p.width * p.height, d = new Float32Array(3 * n), M = [0.485, 0.456, 0.406], S = [0.229, 0.224, 0.225]; for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) d[c * n + i] = (p.data[i * 4 + c] / 255 - M[c]) / S[c]; return tensor(d, [1, 3, p.height, p.width]) }
const png = (w: number, h: number, v: (i: number) => [number, number, number]) => { const c = createCanvas(w, h), g = c.getContext('2d'), im = g.createImageData(w, h); for (let i = 0; i < w * h; i++) { const [r, gg, b] = v(i); im.data.set([r, gg, b, 255], i * 4) } g.putImageData(im, 0, 0); return c.toBuffer('image/png') }
/** nearness 0..1, 16 bits as red·256 + green, so that a relief has no steps. A plain grey picture works as well */
export async function depth(p: Pixels): Promise<{ png: Buffer; w: number; h: number; v: Float32Array }> {
  const s = await model('depth'), k = 700 / Math.max(p.width, p.height), w = Math.max(14, Math.round(p.width * k / 14) * 14), h = Math.max(14, Math.round(p.height * k / 14) * 14), out = await s.run({ [s.inputNames[0]]: chw(resize(p, w, h)) }), t = out[s.outputNames[0]], d = Float32Array.from(t.data as ArrayLike<number>), [H, W] = t.dims.slice(-2)
  const q = d.slice().sort(), lo = q[Math.floor(q.length * 0.002)], hi = q[Math.floor(q.length * 0.998)], v = d.map(x => Math.min(1, Math.max(0, (x - lo) / (hi - lo || 1))))
  return { w: W, h: H, v, png: png(W, H, i => { const x = Math.round(v[i] * 65535); return [x >> 8, x & 255, x >> 8] }) }
}
export async function subject(p: Pixels): Promise<{ png: Buffer; w: number; h: number; v: Float32Array }> {
  const s = await model('cut'), N = 1024, out = await s.run({ [s.inputNames[0]]: chw(resize(p, N, N)) }), t = out[s.outputNames[0]].data as ArrayLike<number>, v = Float32Array.from(t), log = v.some(x => x < -0.01 || x > 1.01); if (log) for (let i = 0; i < v.length; i++) v[i] = 1 / (1 + Math.exp(-v[i]))
  const w = Math.round(N * Math.min(1, p.width / p.height)), h = Math.round(N * Math.min(1, p.height / p.width)); return { w: N, h: N, v, png: png(w, h, i => { const x = Math.min(N - 1, Math.floor((i % w + 0.5) / w * N)), y = Math.min(N - 1, Math.floor((((i / w) | 0) + 0.5) / h * N)), g = Math.round(v[y * N + x] * 255); return [g, g, g] }) }
}

// ---- people, fast enough for every frame of a video ----
type Box4 = [number, number, number, number]
const FIG = 1024
/** how much each pixel belongs to a person, on a picture reduced to 1024; only inside `within` (x0 y0 x1 y1, fractions) when given, and with more detail there */
async function figure(p: Pixels, within?: Box4): Promise<{ w: number; h: number; v: Float32Array }> {
  const s = await model('figure'), N = FIG, k = Math.min(1, N / Math.max(p.width, p.height)), w = Math.round(p.width * k), h = Math.round(p.height * k), [a, b, c, d] = within ?? [0, 0, 1, 1]
  const x0 = Math.round(a * p.width), y0 = Math.round(b * p.height), W = Math.max(8, Math.round((c - a) * p.width)), H = Math.max(8, Math.round((d - b) * p.height)); let part = p
  if (within) { const q = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) { const i = (Math.min(p.height - 1, y0 + y) * p.width + x0) * 4; q.set(p.data.subarray(i, i + W * 4), y * W * 4) } part = { width: W, height: H, data: q } }
  const r = resize(part, N, N), t = new Float32Array(3 * N * N); for (let i = 0; i < N * N; i++) for (let j = 0; j < 3; j++) t[j * N * N + i] = r.data[i * 4 + j] / 255
  const out = (await s.run({ [s.inputNames[0]]: tensor(t, [1, 3, N, N]) }))[s.outputNames[0]].data as Float32Array, v = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (((x + 0.5) / w - a) / (c - a)) * N - 0.5, q = (((y + 0.5) / h - b) / (d - b)) * N - 0.5; if (u < 0 || q < 0 || u > N - 1 || q > N - 1) continue
    const i = Math.min(N - 2, u | 0), j = Math.min(N - 2, q | 0), f = u - i, g = q - j, o = j * N + i; v[y * w + x] = Math.min(1, Math.max(0, (out[o] * (1 - f) + out[o + 1] * f) * (1 - g) + (out[o + N] * (1 - f) + out[o + N + 1] * f) * g))
  }
  return { w, h, v }
}
/** box, centre, area, and the point farthest from the border: see Marks.figure. Null where there is nobody */
export function measure(m: { w: number; h: number; v: ArrayLike<number> }): number[] | null {
  const { w, h, v } = m, D = new Float32Array((w + 2) * (h + 2)), W = w + 2; let x0 = w, y0 = h, x1 = 0, y1 = 0, n = 0, sx = 0, sy = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (v[y * w + x] > 0.5) { D[(y + 1) * W + x + 1] = 1e6; n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (n < w * h * 2e-4) return null
  const R2 = Math.SQRT2; let best = 0, at = 0 // distance from the border, in two sweeps
  for (let i = W + 1; i < D.length - W; i++) if (D[i]) D[i] = Math.min(D[i], D[i - 1] + 1, D[i - W] + 1, D[i - W - 1] + R2, D[i - W + 1] + R2)
  for (let i = D.length - W - 1; i > W; i--) if (D[i]) { D[i] = Math.min(D[i], D[i + 1] + 1, D[i + W] + 1, D[i + W + 1] + R2, D[i + W - 1] + R2); if (D[i] > best) { best = D[i]; at = i } }
  const ax = at % W - 1, ay = ((at / W) | 0) - 1; let r2 = Infinity; for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) if (!D[(y + 1) * W + x + 1]) r2 = Math.min(r2, (x - ax) ** 2 + (y - ay) ** 2); best = Math.sqrt(r2) // the sweeps find the place, this the exact distance
  return [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h, (sx / n + 0.5) / w, (sy / n + 0.5) / h, n / (w * h), (at % W - 0.5) / w, (((at / W) | 0) - 0.5) / h, best / w]
}
const greyJpeg = (m: { w: number; h: number }, v: Uint8Array) => { const c = createCanvas(m.w, m.h), g = c.getContext('2d'), im = g.createImageData(m.w, m.h); for (let i = 0; i < v.length; i++) { const j = i * 4; im.data[j] = im.data[j + 1] = im.data[j + 2] = v[i]; im.data[j + 3] = 255 } g.putImageData(im, 0, 0); return c.toBuffer('image/jpeg', 92) }
/** the figure of every frame: the masks as a pack, the numbers in the marks */
async function figures(p: string, v: Media, o: LookOpts): Promise<Marks['figure']> {
  const jpg: Uint8Array[] = [], at: (number[] | null)[] = [], keep: Uint8Array[] = []; let dim = { w: 0, h: 0 }, told = Date.now()
  const flush = (n: number) => { // the middle one of three: a hole that lasts one frame closes, and nothing drags behind
    const a = keep[Math.max(0, n - 1)], b = keep[n], c = keep[Math.min(keep.length - 1, n + 1)], q = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) q[i] = Math.max(Math.min(a[i], b[i]), Math.min(Math.max(a[i], b[i]), c[i]))
    jpg.push(greyJpeg(dim, q)); at.push(measure({ ...dim, v: Float32Array.from(q, x => x / 255) })); if (n) keep[n - 1] = new Uint8Array(0)
  }
  for (let n = 0; n < v.frames; n++) { const m = await figure(await v.frame(n), o.within as Box4); dim = m; keep.push(Uint8Array.from(m.v, x => Math.round(x * 255))); if (n) flush(n - 1); if (Date.now() - told > 15000) { told = Date.now(); say(`  figure ${n + 1}/${v.frames}`) } }
  flush(v.frames - 1)
  const first = at.find(Boolean); if (!first) throw new MoonError(`${path.basename(p)}: nobody found; --within x0,y0,x1,y1 says where to look`)
  let last = first; const full = at.map(x => (last = x ?? last)), soft = full.map((_, n) => { const r = new Array(10).fill(0); let w = 0; for (let j = -5; j <= 5; j++) { const f = full[Math.max(0, Math.min(full.length - 1, n + j))], q = Math.exp(-(j * j) / 10); w += q; f.forEach((x, i) => (r[i] += x * q)) } return r.map(x => +(x / w).toFixed(5)) })
  const from = o.from ?? 0; fs.writeFileSync(lookFile(p, 'cut.pack'), packFrames(jpg, v.fps, from)); return { fps: v.fps, from, at: soft }
}

// ---- corners, and corners that move ----
interface Grey { w: number; h: number; d: Float32Array }
const grey = (p: Pixels, long: number): Grey => { const k = Math.min(1, long / Math.max(p.width, p.height)), w = Math.max(8, Math.round(p.width * k)), h = Math.max(8, Math.round(p.height * k)), s = resize(p, w, h), d = new Float32Array(w * h); for (let i = 0; i < w * h; i++) d[i] = 0.299 * s.data[i * 4] + 0.587 * s.data[i * 4 + 1] + 0.114 * s.data[i * 4 + 2]; return { w, h, d } }
/** Shi-Tomasi: places that look like nothing right next to them, strongest first, never closer than `gap` */
function corners(g: Grey, max: number, gap: number, taken: Spot[] = [], on?: (x: number, y: number) => number): [number, number, number][] {
  const { w, h, d } = g, xx = new Float32Array(w * h), yy = xx.slice(), xy = xx.slice(), list: [number, number, number][] = []
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x, a = (d[i + 1] - d[i - 1]) / 2, b = (d[i + w] - d[i - w]) / 2; xx[i] = a * a; yy[i] = b * b; xy[i] = a * b }
  const R = 3; for (let y = R + 2; y < h - R - 2; y++) for (let x = R + 2; x < w - R - 2; x++) { let a = 0, b = 0, c = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const k = (y + j) * w + x + i; a += xx[k]; b += yy[k]; c += xy[k] } const m = ((a + b) / 2 - Math.sqrt(((a - b) / 2) ** 2 + c * c)) * (on ? on((x + 0.5) / w, (y + 0.5) / h) : 1); if (m > 60) list.push([x, y, m]) }
  list.sort((a, b) => b[2] - a[2]); const out: [number, number, number][] = [], near = (x: number, y: number) => out.some(p => Math.hypot(p[0] - x, p[1] - y) < gap) || taken.some(p => Math.hypot(p[0] - x, p[1] - y) < gap)
  for (const p of list) { if (out.length >= max) break; if (!near(p[0], p[1])) out.push(p) } const top = out[0]?.[2] ?? 1; return out.map(([x, y, m]) => [x + 0.5, y + 0.5, Math.sqrt(m / top)])
}
const half = (g: Grey): Grey => { const w = g.w >> 1, h = g.h >> 1, d = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * g.w + x * 2; d[y * w + x] = (g.d[i] + g.d[i + 1] + g.d[i + g.w] + g.d[i + g.w + 1]) / 4 } return { w, h, d } }
const pyramid = (g: Grey) => { const l = [g]; while (l.length < 4 && Math.min(g.w, g.h) >> l.length > 24) l.push(half(l[l.length - 1])); return l }
const bil = (g: Grey, x: number, y: number) => { const X = Math.min(g.w - 1.001, Math.max(0, x - 0.5)), Y = Math.min(g.h - 1.001, Math.max(0, y - 0.5)), i = X | 0, j = Y | 0, a = X - i, b = Y - j, k = j * g.w + i; return (g.d[k] * (1 - a) + g.d[k + 1] * a) * (1 - b) + (g.d[k + g.w] * (1 - a) + g.d[k + g.w + 1] * a) * b }
/** Lucas-Kanade, coarse to fine: where the patch around p went */
function follow(A: Grey[], B: Grey[], p: Spot): Spot | null {
  let vx = 0, vy = 0; const R = 5
  for (let l = A.length - 1; l >= 0; l--) {
    const s = 1 / (1 << l), px = p[0] * s, py = p[1] * s, a = A[l], b = B[l], ix: number[] = [], iy: number[] = [], v: number[] = []; let xx = 0, yy = 0, xy = 0; vx *= l === A.length - 1 ? 1 : 2; vy *= l === A.length - 1 ? 1 : 2
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const x = px + i, y = py + j, gx = (bil(a, x + 1, y) - bil(a, x - 1, y)) / 2, gy = (bil(a, x, y + 1) - bil(a, x, y - 1)) / 2; ix.push(gx); iy.push(gy); v.push(bil(a, x, y)); xx += gx * gx; yy += gy * gy; xy += gx * gy }
    const det = xx * yy - xy * xy; if (det < 1e-2) return null
    for (let it = 0; it < 12; it++) { let bx = 0, by = 0, k = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++, k++) { const e = v[k] - bil(b, px + vx + i, py + vy + j); bx += e * ix[k]; by += e * iy[k] } const dx = (yy * bx - xy * by) / det, dy = (xx * by - xy * bx) / det; vx += dx; vy += dy; if (Math.hypot(dx, dy) < 0.02) break }
  }
  const x = p[0] + vx, y = p[1] + vy; return x < 2 || y < 2 || x > A[0].w - 2 || y > A[0].h - 2 ? null : [x, y]
}

// ---- the command ----
export interface LookOpts { eyes?: number[]; mark?: Record<string, Spot>; noDepth?: boolean; noCut?: boolean; spots?: number; fps?: number; from?: number; dur?: number; size?: number; /** cut out the people, frame by frame in a video */ figure?: boolean; /** where they are: x0 y0 x1 y1 as fractions */ within?: number[] }
export interface Looked { file: string; kind: string; width: number; height: number; marks: Marks; depth: boolean; cut: boolean; preview: string; frames?: number }
export async function look(p: string, o: LookOpts = {}): Promise<Looked> {
  const kind = kindOf(p); if (kind === 'scan') throw new MoonError(`${path.basename(p)} is a 3D scan: nothing to look for, it goes straight into forms.mesh`)
  if (o.within && (o.within.length !== 4 || !o.within.every(x => x >= 0 && x <= 1) || o.within[0] >= o.within[2] || o.within[1] >= o.within[3])) throw new MoonError('--within x0,y0,x1,y1: left, top, right, bottom as fractions of the picture (0..1)')
  const old = marksOf(p), only = !!(o.eyes || o.mark), had = (w: 'depth.png' | 'cut.png') => fs.existsSync(lookFile(p, w)), out = path.join(path.dirname(lookFile(p, 'json')), `${path.basename(p)}.look.png`); fs.mkdirSync(path.dirname(out), { recursive: true })
  const hand = (m: Marks, w: number, h: number) => {
    if (o.eyes) { const [a, b, c, d] = o.eyes; if (o.eyes.length !== 4 || !o.eyes.every(x => x >= 0 && x <= 1)) throw new MoonError('--eyes x,y,x,y: the two eyes, left one first, as fractions of the picture (0..1)'); const e = Math.hypot((c - a) * w, (d - b) * h), ux = (c - a) * w / e, uy = (d - b) * h / e, at = (r: number, down: number): Spot => [((a + c) / 2 * w + ux * r * e - uy * down * e) / w, ((b + d) / 2 * h + uy * r * e + ux * down * e) / h], f0 = m.faces?.[0], near = f0 && Math.hypot(f0.eyeL[0] - a, f0.eyeR[0] - c) < 0.1
      const f: Face = { box: near ? f0!.box : [(a + c) / 2 - 1.15 * e / w, (b + d) / 2 - 1.1 * e / h, 2.3 * e / w, 3 * e / h], eyeL: [a, b], eyeR: [c, d], nose: near ? f0!.nose : at(0, 0.62), mouth: near ? f0!.mouth : at(0, 1.1), hand: true }; m.faces = [f, ...(m.faces ?? []).slice(near ? 1 : 0)] }
    if (o.mark) m.points = { ...m.points, ...o.mark }; return m
  }
  if (kind === 'video') {
    const pack = await packVideo(p, { fps: o.fps, from: o.from, dur: o.dur, size: o.size }), { media } = await import('../core/index.ts'), v = await media(p, { fps: o.fps, from: o.from, dur: o.dur, size: o.size }); void pack
    let m: Marks = old ?? {}
    if (!only && o.figure) { const F = await figures(p, v, o); m = { ...m, figure: F } }
    else if (!only) { m = { points: old?.points, figure: old?.figure, clip: { fps: v.fps, from: o.from ?? 0, frames: v.frames }, ...await watch(v, o) } } else if (o.eyes) throw new MoonError('--eyes is for pictures; in a video the eyes are found frame by frame')
    saveMarks(p, hand(m, v.width, v.height)); await preview(v.pixels, { ...m, faces: m.frames?.[0], spots: (m.tracks ?? []).filter(t => t.from === 0).map(t => [...t.xy[0], 1]) }, out, undefined, v.cut || m.figure ? await cutOf(p) : undefined)
    return { file: p, kind, width: v.width, height: v.height, marks: m, depth: false, cut: fs.existsSync(lookFile(p, 'cut.pack')), preview: out, frames: v.frames }
  }
  let px = await decode(fs.readFileSync(p)); const W = px.width, H = px.height, k = 3000 / Math.max(W, H); if (k < 1) px = resize(px, Math.round(W * k), Math.round(H * k))
  let m: Marks = old ?? {}, D: Awaited<ReturnType<typeof depth>> | undefined, C: Awaited<ReturnType<typeof figure>> | undefined
  if (!only && o.figure) { const f = await figure(px, o.within as Box4), q = measure(f); if (!q) throw new MoonError(`${path.basename(p)}: nobody found; --within x0,y0,x1,y1 says where to look`); C = f; fs.writeFileSync(lookFile(p, 'cut.png'), png(f.w, f.h, i => { const g = Math.round(f.v[i] * 255); return [g, g, g] })); m = { ...m, figure: { fps: 0, from: 0, at: [q.map(x => +x.toFixed(5))] } } }
  else if (!only) {
    const mine = old?.faces?.find(f => f.hand), found = await faces(px); m = { points: old?.points, faces: mine ? [mine, ...found.filter(f => Math.hypot(f.eyeL[0] - mine.eyeL[0], f.eyeL[1] - mine.eyeL[1]) > 0.1)] : found }
    if (!o.noCut) { const s = await subject(px); C = s; fs.writeFileSync(lookFile(p, 'cut.png'), s.png); const q = measure(s); if (q) m.figure = { fps: 0, from: 0, at: [q.map(x => +x.toFixed(5))] } }
    if (!o.noDepth) { D = await depth(px); fs.writeFileSync(lookFile(p, 'depth.png'), D.png) }
    const g = grey(px, 640), c = C; m.spots = corners(g, o.spots ?? 60, Math.max(g.w, g.h) / 32, [], c && ((x, y) => (c.v[Math.floor(y * c.h) * c.w + Math.floor(x * c.w)] > 0.6 ? 1 : 0))).map(([x, y, s]) => [+(x / g.w).toFixed(4), +(y / g.h).toFixed(4), +s.toFixed(3)])
  }
  saveMarks(p, hand(m, px.width, px.height)); await preview(px, m, out, D, C)
  return { file: p, kind: 'image', width: W, height: H, marks: m, depth: had('depth.png'), cut: had('cut.png'), preview: out }
}
async function cutOf(p: string) { const c = unpackFrames(new Uint8Array(fs.readFileSync(lookFile(p, 'cut.pack'))).buffer), q = await decode(c.at(0)); return { w: q.width, h: q.height, v: Float32Array.from({ length: q.width * q.height }, (_, i) => q.data[i * 4] / 255) } }
async function watch(v: { frames: number; frame(n: number): Promise<Pixels>; width: number; height: number }, o: LookOpts): Promise<Marks> {
  const frames: Face[][] = [], live: { t: Track; at: Spot }[] = [], tracks: Track[] = [], want = o.spots ?? 40; let was: Grey[] | null = null, id = 0, told = Date.now()
  for (let n = 0; n < v.frames; n++) {
    const p = await v.frame(n); frames.push(await faces(p, true)); const g = grey(p, 480), now = pyramid(g)
    if (was) for (const l of [...live]) { const q = follow(was, now, l.at), back = q && follow(now, was, q); if (!q || !back || Math.hypot(back[0] - l.at[0], back[1] - l.at[1]) > 1) { live.splice(live.indexOf(l), 1); continue } l.at = q; l.t.xy.push([+(q[0] / g.w).toFixed(4), +(q[1] / g.h).toFixed(4)]) }
    if (n % 8 === 0 && live.length < want) for (const [x, y] of corners(g, want - live.length, Math.max(g.w, g.h) / 28, live.map(l => l.at))) { const t: Track = { id: id++, from: n, xy: [[+(x / g.w).toFixed(4), +(y / g.h).toFixed(4)]] }; tracks.push(t); live.push({ t, at: [x, y] }) }
    was = now; if (Date.now() - told > 2000) { told = Date.now(); say(`  ${n + 1}/${v.frames}`) }
  }
  return { frames: steady(frames), tracks: tracks.filter(t => t.xy.length >= 6) }
}
/** the same face keeps its place in the list; gaps of up to half a second are bridged, the shaking of the detector is averaged out */
function steady(fr: Face[][]): Face[][] {
  const N = fr.length, lanes: (Face | undefined)[][] = [], c = (f: Face) => [f.box[0] + f.box[2] / 2, f.box[1] + f.box[3] / 2]
  for (let n = 0; n < N; n++) for (const f of fr[n]) { let best: (Face | undefined)[] | undefined, d = 0.6 * Math.max(f.box[2], 0.03); for (const l of lanes) { if (l[n]) continue; let k = n - 1; while (k >= 0 && k > n - 16 && !l[k]) k--; const g = l[k]; if (!g) continue; const e = Math.hypot(c(g)[0] - c(f)[0], c(g)[1] - c(f)[1]); if (e < d) { d = e; best = l } } if (!best) lanes.push((best = new Array(N))); best[n] = f }
  const vec = (f: Face) => [...f.box, ...f.eyeL, ...f.eyeR, ...f.nose, ...f.mouth], un = (v: number[], s?: number): Face => { const r = v.map(x => +x.toFixed(5)); return { box: r.slice(0, 4) as any, eyeL: [r[4], r[5]], eyeR: [r[6], r[7]], nose: [r[8], r[9]], mouth: [r[10], r[11]], score: s } }
  const area = (l: (Face | undefined)[]) => l.reduce((s, f) => s + (f ? f.box[2] * f.box[3] : 0), 0), out: Face[][] = Array.from({ length: N }, () => [])
  for (const l of lanes.filter(l => l.filter(Boolean).length >= Math.min(5, N)).sort((a, b) => area(b) - area(a))) {
    const at = [...l.keys()].filter(n => l[n]); for (let i = 1; i < at.length; i++) { const [a, b] = [at[i - 1], at[i]]; for (let n = a + 1; n < b; n++) { const u = vec(l[a]!), v = vec(l[b]!), k = (n - a) / (b - a); l[n] = un(u.map((x, j) => x + (v[j] - x) * k)) } }
    for (let n = 0; n < N; n++) { const f = l[n]; if (!f) continue; let w = 0; const s = new Array(12).fill(0); for (let j = -4; j <= 4; j++) { const g = l[n + j]; if (!g) continue; const q = Math.exp(-(j * j) / 6); w += q; vec(g).forEach((x, i) => (s[i] += x * q)) } out[n].push(un(s.map(x => x / w), f.score)) }
  }
  return out
}
/** what was found, drawn on the picture: for whoever has to judge it */
async function preview(px: Pixels, m: Marks, out: string, D?: { w: number; h: number; v: Float32Array }, C?: { w: number; h: number; v: Float32Array }) {
  const H = 900, w = Math.round(H * px.width / px.height), n = 1 + +!!D + +!!C, s = resize(px, w, H), c = createCanvas(w * n, H), g = c.getContext('2d'), im = g.createImageData(w, H); im.data.set(s.data); g.putImageData(im, 0, 0)
  const map = (q: { w: number; h: number; v: Float32Array }, at: number) => { const i = g.createImageData(w, H); for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const v = q.v[Math.floor((y + 0.5) / H * q.h) * q.w + Math.floor((x + 0.5) / w * q.w)] * 255; i.data.set([v, v, v, 255], (y * w + x) * 4) } g.putImageData(i, at * w, 0) }; if (D) map(D, 1); if (C) map(C, n - 1)
  g.lineWidth = 1.5; g.font = '15px "Moon Mono 500"'; const tag = (t: string, x: number, y: number) => { g.fillStyle = '#000'; g.fillRect(x, y - 14, g.measureText(t).width + 6, 18); g.fillStyle = '#fff'; g.fillText(t, x + 3, y) }
  for (const [x, y] of m.spots ?? []) { g.strokeStyle = '#4af'; g.strokeRect(x * w - 3, y * H - 3, 6, 6) }
  ;(m.faces ?? []).forEach((f, i) => { g.strokeStyle = '#fff'; g.strokeRect(f.box[0] * w, f.box[1] * H, f.box[2] * w, f.box[3] * H); tag(`face ${i}${f.score ? ` ${f.score.toFixed(2)}` : ''}`, f.box[0] * w, f.box[1] * H); for (const k of ['eyeL', 'eyeR', 'nose', 'mouth'] as const) { const [x, y] = [f[k][0] * w, f[k][1] * H]; g.strokeStyle = '#fd3'; g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); g.stroke(); tag(k, x + 10, y - 6) } })
  for (const [k, [x, y]] of Object.entries(m.points ?? {})) { g.strokeStyle = '#f55'; g.beginPath(); g.arc(x * w, y * H, 7, 0, 7); g.stroke(); tag(k, x * w + 10, y * H) }
  fs.writeFileSync(out, c.toBuffer('image/png'))
}
