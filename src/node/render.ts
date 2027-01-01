import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync, rmSync, renameSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createCanvas, loadImage, ImageData } from '@napi-rs/canvas'
import { FORMATS, MoonError } from '../core/index.ts'
import type { Renderer } from '../core/engine.ts'
import { createRenderer } from '../core/sequence.ts'
import { nodeHost, FFMPEG, NO_FFMPEG, loadScene, lost } from './host.ts'
import { soundFile } from './home.ts'

export interface Opts { format?: string; scale?: number; quality?: number; fps?: number
  /** pin params: `['k=0.5', 'at=0,1']` */ set?: string[]; /** only this layer: name or number from 1 */ solo?: string; /** other music */ audio?: string; /** other length, seconds */ duration?: number }

/** the scene with the changes asked on the command line; the file is not touched */
export function tweak(def: any, o: Opts): any {
  const d = { ...def }
  if (o.audio) d.audio = { file: soundFile(o.audio, process.cwd()) }
  if (o.duration !== undefined) { if (def.isSequence) throw new MoonError('--duration: a sequence lasts as long as its shots'); if (!(o.duration > 0)) throw new MoonError('--duration: seconds, more than 0'); d.duration = o.duration }
  for (const s of o.set ?? []) {
    const [, k, raw] = s.match(/^\s*(\w+)\s*=\s*(.+)$/) ?? [], v = raw?.split(',').map(Number)
    if (!k || !v.every(Number.isFinite)) throw new MoonError(`--set ${s}: write name=number or name=x,y,z`)
    if (!(k in (def.params ?? {}))) throw new MoonError(`--set ${s}: no param "${k}" — ${Object.keys(def.params ?? {}).join(', ') || 'this scene has none'}`)
    d.params = { ...d.params, [k]: v.length > 1 ? v : v[0] }
  }
  if (o.solo !== undefined) {
    const ls = (def.layers ?? []).filter(Boolean), i = ls.findIndex((l: any, i: number) => l.name === o.solo || String(i + 1) === o.solo)
    if (i < 0) throw new MoonError(`--solo ${o.solo}: no such layer — ${ls.map((l: any, i: number) => `${i + 1} ${l.name ?? l.kind}`).join(', ') || 'a sequence has none'}`)
    d.layers = ls.map((l: any, j: number) => (j === i ? l : { ...l, opacity: 0 }))
  }
  return d
}

export function sizeOf(format: string, scale = 1): [number, number] {
  const f = FORMATS[format] ?? format.split('x').map(Number)
  if (f.length !== 2 || f.some(x => !(x > 0))) throw new MoonError(`unknown format "${format}" — use ${Object.keys(FORMATS).join(', ')} or WxH`)
  return f.map(x => Math.round(x * scale / 2) * 2) as [number, number]
}
export async function open(file: string, o: Opts = {}): Promise<Renderer> {
  const host = await nodeHost(), { def: written, source } = await loadScene(file), def = tweak(written, o)
  const [W, H] = sizeOf(o.format ?? def.format ?? '9:16', o.scale ?? 1)
  const make = async () => makeRenderer(await nodeHost(), def, { W, H, quality: o.quality, fps: o.fps, source })
  const r = await make().catch(async e => { await tick(); if (!lost.has(host.device)) throw e; return make() }); revive.set(r, make); return r
}
/** how to rebuild a renderer whose GPU device died */
const revive = new WeakMap<Renderer, () => Promise<Renderer>>()
const tick = (ms = 60) => new Promise(ok => setTimeout(ok, ms))
/** run GPU work on a renderer; if macOS takes the device away, rebuild and try again */
export async function steady<T>(r: Renderer, work: (r: Renderer) => Promise<T>, tries = 5): Promise<T> {
  for (let k = 0; ; k++) {
    let out: any, err: any; try { out = await Promise.race([work(r), r.device.lost.then(() => { throw new Error('GPU lost') })]) } catch (e) { err = e; await tick() }
    if (!lost.has(r.device)) { if (err) throw err; return out }
    const make = revive.get(r); if (!make || k >= tries) throw new MoonError('the GPU keeps being taken away by the system: lower --quality or --scale, or close other GPU work')
    await tick(500 * (k + 1)); r = await make(); revive.set(r, make)
  }
}
export async function makeRenderer(host: any, def: any, o: any): Promise<Renderer> { return createRenderer(host, def, o) }

/** pixel readback with a small ring of staging buffers, so GPU and encoder overlap */
export class Reader {
  r: Renderer; bpr: number; pool: GPUBuffer[] = []
  constructor(r: Renderer) { this.r = r; this.bpr = Math.ceil((r.W * 4) / 256) * 256 }
  grab(): Promise<Buffer> {
    const { r, bpr } = this, d = r.device
    const b = this.pool.pop() ?? d.createBuffer({ size: bpr * r.H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
    const e = d.createCommandEncoder(); e.copyTextureToBuffer({ texture: r.out }, { buffer: b, bytesPerRow: bpr }, [r.W, r.H]); d.queue.submit([e.finish()])
    return b.mapAsync(GPUMapMode.READ).then(() => {
      const src = new Uint8Array(b.getMappedRange()), row = r.W * 4, out = Buffer.allocUnsafe(row * r.H)
      if (bpr === row) out.set(src); else for (let y = 0; y < r.H; y++) out.set(src.subarray(y * bpr, y * bpr + row), y * row)
      b.unmap(); this.pool.push(b); return out
    })
  }
}
export function toCanvas(px: Buffer, w: number, h: number) { const c = createCanvas(w, h); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer, px.byteOffset, px.length), w, h), 0, 0); return c }
export function savePng(px: Buffer, w: number, h: number, out: string) { mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); writeFileSync(out, toCanvas(px, w, h).toBuffer('image/png')) }

/** exposure statistics so a model can judge a frame numerically */
export function stats(px: Buffer, w: number, h: number) {
  const hist = new Float64Array(256); let n = 0
  for (let i = 0; i < px.length; i += 16) { hist[Math.round(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114)]++; n++ }
  let mean = 0, black = 0, white = 0, acc = 0, p50 = -1, p99 = -1
  for (let i = 0; i < 256; i++) { mean += i * hist[i]; if (i < 6) black += hist[i]; if (i > 249) white += hist[i]; acc += hist[i]; if (p50 < 0 && acc >= n * 0.5) p50 = i; if (p99 < 0 && acc >= n * 0.99) p99 = i }
  const r = (x: number) => Math.round(x * 1000) / 1000
  return { mean: r(mean / n / 255), p50: r(p50 / 255), p99: r(p99 / 255), black: r(black / n), white: r(white / n) }
}

export function wav(L: Float32Array, R: Float32Array, sr: number) {
  const n = L.length, b = Buffer.alloc(44 + n * 8)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 8, 28); b.writeUInt16LE(8, 32); b.writeUInt16LE(32, 34); b.write('data', 36); b.writeUInt32LE(n * 8, 40)
  const f = new Float32Array(n * 2); for (let i = 0; i < n; i++) { f[i * 2] = L[i]; f[i * 2 + 1] = R[i] }
  b.set(new Uint8Array(f.buffer), 44); return b
}

export interface VideoOpts { out: string; from?: number; to?: number; crf?: number; /** bitrate ceiling, Mbit/s (default 32: grain would otherwise explode the file) */ mbps?: number; onProgress?: (done: number, total: number, fps: number) => void; signal?: AbortSignal }
export async function renderVideo(r: Renderer, o: VideoOpts) {
  const from = o.from ?? 0, to = Math.min(o.to ?? r.duration, r.duration), n0 = Math.round(from * r.fps), n1 = Math.max(n0 + 1, Math.round(to * r.fps)), total = n1 - n0
  mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true })
  const ext = path.extname(o.out).slice(1).toLowerCase() || 'mp4'
  const args = ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${r.W}x${r.H}`, '-r', String(r.fps), '-i', '-']
  let tmp = ''
  const sound = !r.audio.silent && ext !== 'gif'
  if (sound) { tmp = path.join(os.tmpdir(), `moon-${process.pid}-${Date.now()}.wav`); writeFileSync(tmp, wav(r.audio.L, r.audio.R, r.audio.sr)); args.push('-ss', String(from), '-i', tmp) }
  if (ext === 'gif') args.push('-filter_complex', `fps=${Math.min(25, r.fps)},scale=${Math.min(540, r.W)}:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`)
  else if (ext === 'mov') args.push('-c:v', 'prores_ks', '-profile:v', '3', '-pix_fmt', 'yuv422p10le')
  else args.push('-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(o.crf ?? 17), ...(o.mbps === 0 ? [] : ['-maxrate', `${o.mbps ?? 32 * Math.max(1, r.W * r.H / 2073600)}M`, '-bufsize', `${2 * (o.mbps ?? 32 * Math.max(1, r.W * r.H / 2073600))}M`]), '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart')
  if (sound) args.push('-c:a', ext === 'mov' ? 'pcm_s16le' : 'aac', ...(ext === 'mov' ? [] : ['-b:a', '256k']))
  // the film takes its name only when it is whole: stopping a render never damages the previous one
  const part = path.join(path.dirname(path.resolve(o.out)), `.part-${process.pid}-${path.basename(o.out)}`), clean = () => { ff.kill('SIGKILL'); rmSync(part, { force: true }); if (tmp) rmSync(tmp, { force: true }) }
  args.push('-t', String(total / r.fps), part)
  const ff = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'] }); let err = ''; process.once('exit', clean)
  ff.stderr.on('data', d => (err += d)); ff.stdin.on('error', () => {})
  const closed = new Promise<void>((ok, no) => ff.on('error', (e: any) => no(e.code === 'ENOENT' ? new MoonError(NO_FFMPEG) : e)).on('close', c => (c ? no(new Error(`ffmpeg: ${err.trim()}`)) : ok()))); closed.catch(() => {})
  const t0 = performance.now()
  let done = n0 // frames safely handed to the encoder
  const put = async (px: Buffer) => { done++; if (!ff.stdin.write(px)) await Promise.race([new Promise(ok => ff.stdin.once('drain', ok)), closed]) }
  try {
    await steady(r, async r => {
      const reader = new Reader(r), alive = async (p: Promise<Buffer>) => { const px = await p; if (lost.has(r.device)) throw new Error('GPU lost'); return px }
      let pend: Promise<Buffer> | null = null
      if (done > 0) await r.still(done / r.fps)
      for (let k = done; k < n1; k++) {
        if (o.signal?.aborted) { ff.kill(); throw new Error('cancelled') }
        await r.frame(k / r.fps)
        const next = reader.grab(); next.catch(() => {}); if (pend) await put(await alive(pend)); pend = next
        o.onProgress?.(k - n0 + 1, total, (k - n0 + 1) / (performance.now() - t0) * 1000)
      }
      if (pend) await put(await alive(pend))
    })
    ff.stdin.end(); await closed; renameSync(part, o.out)
  } catch (e) { ff.kill(); throw e } finally { clean(); process.off('exit', clean) }
  return { out: path.resolve(o.out), frames: total, seconds: total / r.fps, ms: Math.round(performance.now() - t0), size: `${r.W}x${r.H}` }
}

/** Grid of frames in one image: how a model watches a video. */
export async function sheet(r: Renderer, times: number[], out: string, cols = 4, cell = 480) {
  const ch = Math.round(cell * r.H / r.W), rows = Math.ceil(times.length / cols), pad = 4, c = createCanvas(cols * (cell + pad) - pad, rows * (ch + pad) - pad), g = c.getContext('2d'), reader = new Reader(r), info: any[] = []
  g.fillStyle = '#333'; g.fillRect(0, 0, c.width, c.height)
  for (let i = 0; i < times.length; i++) {
    await r.still(times[i]); const px = await reader.grab(), x = (i % cols) * (cell + pad), y = Math.floor(i / cols) * (ch + pad)
    info.push({ t: Math.round(times[i] * 1000) / 1000, ...stats(px, r.W, r.H) })
    g.drawImage(toCanvas(px, r.W, r.H), x, y, cell, ch)
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, y, 64, 20); g.fillStyle = '#fff'; g.font = '15px "Moon Mono"'; g.fillText(`${times[i].toFixed(2)}s`, x + 5, y + 15)
  }
  mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); writeFileSync(out, c.toBuffer('image/png')); return info
}

/** the picture that stands for a scene: of a few instants, the one with most contrast and least clipping. Returns its time */
export async function poster(file: string, out: string): Promise<number> {
  const r = await open(file, { scale: 0.4, quality: 0.5 })
  const best = await steady(r, async r => {
    const rd = new Reader(r); let b = { t: 0, score: -1, px: Buffer.alloc(0) as Buffer }
    for (const k of [0.18, 0.34, 0.5, 0.66, 0.82]) {
      const t = r.duration * k; await r.still(t); const px = await rd.grab(); let n = 0, s = 0, q = 0, clip = 0
      for (let i = 0; i < px.length; i += 16) { const l = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255; n++; s += l; q += l * l; if (l > 0.98) clip++ }
      const m = s / n, dark = clip / n > 0.4 ? 0 : clip / n, score = Math.sqrt(Math.max(0, q / n - m * m)) * (1 - dark); if (score > b.score) b = { t, score, px } // a white page is not clipping
    }
    return b
  })
  mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, toCanvas(best.px, r.W, r.H).toBuffer('image/jpeg', 88)); r.dispose(); return best.t
}
/** posters side by side, with names */
export async function board(items: { name: string; path?: string }[], out: string) {
  const cols = Math.min(6, Math.max(1, items.length)), w = 270, hh = 480, c = createCanvas(cols * w, Math.max(1, Math.ceil(items.length / cols)) * (hh + 32)), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.font = '17px "Moon Mono"'
  for (const [i, it] of items.entries()) {
    const x = (i % cols) * w, y = Math.floor(i / cols) * (hh + 32)
    if (it.path) { const im = await loadImage(it.path), k = Math.min(w / im.width, hh / im.height); g.drawImage(im, x + (w - im.width * k) / 2, y + (hh - im.height * k) / 2, im.width * k, im.height * k) }
    g.fillStyle = it.path ? '#ddd' : '#b89c8a'; g.fillText(it.path ? it.name : `${it.name}  does not run`, x + 8, y + hh + 21)
  }
  writeFileSync(out, c.toBuffer('image/jpeg', 88))
}
