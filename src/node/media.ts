// Files behind media(): where they are, what is known about them, and videos turned into numbered pictures.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { MoonError, packFrames, type Marks, type MediaHost, type MediaOpts, type Pixels } from '../core/index.ts'
import { shrink as resize } from '../core/media.ts'
import * as Cache from './cache.ts'
import { dirs, discard } from './home.ts'
import { ROOT } from './root.ts'

export const KINDS = { image: /\.(jpe?g|png|webp|avif)$/i, video: /\.(mp4|mov|m4v|webm|gif)$/i, scan: /\.(stl|ply|obj|glb)$/i }
export const kindOf = (f: string) => (Object.keys(KINDS) as (keyof typeof KINDS)[]).find(k => KINDS[k].test(f))
const isFile = (p: string) => { try { return fs.statSync(p).isFile() } catch { return false } }
/** next to `base`, in media/, or a path; last, the pictures that come with MoonView */
export function mediaFile(file: string, base = dirs().scenes): string {
  const f = file.replace(/^~(?=\/|$)/, os.homedir()), p = [path.resolve(base, f), path.join(dirs().media, f), path.join(ROOT, 'media', f), path.join(fetched(), f)].find(isFile)
  if (!p) throw new MoonError(`media not found: ${file}   (moon media lists what is in ${dirs().media}, moon media add <file> puts more there)`)
  if (!kindOf(p)) throw new MoonError(`${file}: not a picture, video or 3D scan`); return p
}
// ---- the pictures of the demos. In the repository they are in media/; the npm package only carries their list (scripts/npm.mjs), and each one is downloaded the first time a scene asks for it
interface Remote { version: string; from: string; files: Record<string, { size: number; depth: boolean; cut: boolean; faces?: number; /** path from media/ → sha256 */ parts: Record<string, string> }> }
const LIST = path.join(ROOT, 'media/gallery.json'), fetched = () => path.join(dirs().state, 'gallery')
let list: Remote | null | undefined; const remote = () => (list === undefined ? (list = isFile(LIST) ? JSON.parse(fs.readFileSync(LIST, 'utf8')) as Remote : null) : list), coming = new Map<string, Promise<void>>()
async function bring(file: string) {
  const r = remote()!, dir = fetched()
  for (const [part, sum] of Object.entries(r.files[file].parts)) { // the file itself is the last one: when it is there, so is the rest
    const to = path.join(dir, part), url = `${process.env.MOON_GALLERY ?? r.from}/${part}`, fail = (why: string) => new MoonError(`${file} comes with the demos and is downloaded the first time it is used: ${why}   (${url})`)
    const a = await fetch(url, { signal: AbortSignal.timeout(120e3) }).catch(e => { throw fail(e.cause?.code ?? e.message) }); if (!a.ok) throw fail(`the server answered ${a.status}`)
    const b = Buffer.from(await a.arrayBuffer()); if (createHash('sha256').update(b).digest('hex') !== sum) throw fail('what arrived is not the file that was expected')
    fs.mkdirSync(path.dirname(to), { recursive: true }); const tmp = `${to}.${process.pid}.tmp`; fs.writeFileSync(tmp, b); fs.renameSync(tmp, to)
  }
}
/** like mediaFile; a picture of the demos that is not here yet is downloaded */
export async function findMedia(file: string, base?: string): Promise<string> {
  try { return mediaFile(file, base) } catch (e) {
    if (!Object.hasOwn(remote()?.files ?? {}, file)) throw e
    let c = coming.get(file); if (!c) { c = bring(file).finally(() => coming.delete(file)); coming.set(file, c) } await c; return mediaFile(file, base)
  }
}
/** what `moon look` learned about a file is kept beside it, in .look/ */
export const lookFile = (p: string, what: 'json' | 'depth.png' | 'cut.png' | 'cut.pack') => path.join(path.dirname(p), '.look', `${path.basename(p)}.${what}`)
/** the cut-out: one picture, or a pack of them for a video */
export const cutFile = (p: string) => lookFile(p, KINDS.video.test(p) ? 'cut.pack' : 'cut.png')
export const marksOf = (p: string): Marks | undefined => { const f = lookFile(p, 'json'); if (!isFile(f)) return; try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e: any) { throw new MoonError(`${f}: ${e.message}`) } }
export function saveMarks(p: string, m: Marks) { const f = lookFile(p, 'json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(m)) }

export async function decode(bytes: Uint8Array): Promise<Pixels> { const m = await loadImage(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)), c = createCanvas(m.width, m.height), g = c.getContext('2d'); g.drawImage(m, 0, 0); return { width: m.width, height: m.height, data: g.getImageData(0, 0, m.width, m.height).data } }
export { resize }
const LIMIT = 20
/** a video as numbered jpegs in one block. The frames are taken once and remembered, so that any instant can be asked for, in any order */
export async function packVideo(p: string, o: MediaOpts = {}): Promise<Buffer> {
  const s = fs.statSync(p), fps = o.fps ?? 30, size = o.size ?? 1280, from = o.from ?? 0, dur = o.dur ?? LIMIT, key = createHash('sha256').update(JSON.stringify(['video1', p, s.size, s.mtimeMs, fps, size, from, dur])).digest('hex')
  const have = Cache.enabled() && Cache.find(key); if (have) return fs.promises.readFile(have)
  if (!(fps > 0 && fps <= 120 && size >= 16 && size <= 4096 && dur > 0 && from >= 0)) throw new MoonError(`${path.basename(p)}: fps up to 120, size 16-4096, dur > 0`)
  const { run, FFMPEG } = await import('./host.ts')
  const raw = await run(FFMPEG, ['-v', 'error', '-ss', String(from), '-t', String(dur), '-i', p, '-vf', `fps=${fps},scale='min(iw,if(gte(iw,ih),${size},-2))':'min(ih,if(gte(iw,ih),-2,${size}))':flags=area`, '-pix_fmt', 'yuvj444p', '-q:v', '3', '-c:v', 'mjpeg', '-f', 'image2pipe', '-']).catch(e => { throw new MoonError(`${path.basename(p)}: ${e.message}`) })
  const frames: Uint8Array[] = []; let a = -1 // FFD8 starts a picture, FFD9 ends it; neither appears inside the compressed data
  for (let i = 0; i + 1 < raw.length; i++) if (raw[i] === 0xff) { if (raw[i + 1] === 0xd8 && a < 0) a = i; else if (raw[i + 1] === 0xd9 && a >= 0) { frames.push(raw.subarray(a, i + 2)); a = -1; i++ } }
  if (!frames.length) throw new MoonError(`${path.basename(p)}: no pictures between ${from}s and ${from + dur}s`)
  const pack = Buffer.from(packFrames(frames, fps)); if (Cache.enabled()) { const r = Cache.room(key); try { await fs.promises.writeFile(r.tmp, pack); r.keep() } catch { r.drop() } } return pack
}
const buf = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
/** what the browser needs before it asks for the bytes; `v` changes when any of it does */
export function infoOf(p: string) {
  const at = (f: string) => (isFile(f) ? fs.statSync(f).mtimeMs : 0), d = at(lookFile(p, 'depth.png')), c = at(cutFile(p))
  return { name: path.basename(p), pack: KINDS.video.test(p), marks: marksOf(p), depth: d, cut: c, v: at(p) }
}
/** scenes ask for files near themselves: the folder of the scene being loaded */
export const near = { dir: undefined as string | undefined }
export const nodeMedia: MediaHost = {
  async read(file, o) {
    const p = await findMedia(file, near.dir), i = infoOf(p), side = async (f: string, on: number) => (on ? buf(await fs.promises.readFile(f)) : undefined)
    return { ...i, bytes: buf(i.pack ? await packVideo(p, o) : await fs.promises.readFile(p)), depth: await side(lookFile(p, 'depth.png'), i.depth), cut: await side(cutFile(p), i.cut) }
  },
  decode, resize,
}

export interface MediaInfo { file: string; kind: string; size: number; mtime: number; faces?: number; depth: boolean; cut: boolean; /** it comes with MoonView */ gallery?: boolean; /** and has not been downloaded yet */ away?: boolean }
export function listMedia(): MediaInfo[] {
  const own = listIn(dirs().media), G = path.join(ROOT, 'media'); if (G === dirs().media) return own
  const here = [...listIn(G), ...listIn(fetched())], away = Object.entries(remote()?.files ?? {}).filter(([f]) => !here.some(h => h.file === f)).map(([file, { parts, ...x }]) => ({ file, kind: kindOf(file)!, mtime: 0, ...x, away: true }))
  return [...own, ...[...here, ...away].filter(g => !own.some(o => o.file === g.file)).map(g => ({ ...g, gallery: true })).sort((a, b) => a.file.localeCompare(b.file))]
}
function listIn(d: string): MediaInfo[] {
  if (!fs.existsSync(d)) return []
  return fs.readdirSync(d).filter(f => !f.startsWith('.') && kindOf(f)).map(f => { const p = path.join(d, f), s = fs.statSync(p), m = marksOf(p); return { file: f, kind: kindOf(f)!, size: s.size, mtime: s.mtimeMs, faces: m ? (m.frames?.[0] ?? m.faces ?? []).length : undefined, depth: isFile(lookFile(p, 'depth.png')), cut: isFile(cutFile(p)) } }).sort((a, b) => a.file.localeCompare(b.file))
}
/** copy a file into media/, under a name nothing else has */
export function addMedia(src: string): string {
  const p = path.resolve(src.replace(/^~(?=\/)/, os.homedir())); if (!isFile(p)) throw new MoonError(`no file ${src}`); if (!kindOf(p)) throw new MoonError(`${path.basename(p)}: pictures jpg png webp avif, videos mp4 mov webm gif, scans stl ply obj glb`)
  const to = freeName(path.basename(p)); fs.copyFileSync(p, to, fs.constants.COPYFILE_EXCL); return to
}
export function freeName(name: string) { const d = dirs().media; fs.mkdirSync(d, { recursive: true }); const clean = name.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '') || 'media', e = path.extname(clean), b = clean.slice(0, clean.length - e.length).replace(/[-.]+$/, '') || 'media'; let f = b + e; for (let i = 2; fs.existsSync(path.join(d, f)); i++) f = `${b}-${i}${e}`; return path.join(d, f) }
export function removeMedia(file: string) { const p = path.join(dirs().media, path.basename(file)); if (!isFile(p)) throw new MoonError(`no media "${file}"`); for (const k of ['json', 'depth.png', 'cut.png', 'cut.pack'] as const) fs.rmSync(lookFile(p, k), { force: true }); return discard(p) }
