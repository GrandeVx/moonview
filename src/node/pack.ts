// A folder (and its zip) with films to be looked at and judged, by somebody who does not have MoonView: open index.html, that is all.
import fs from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { ROOT } from './root.ts'
import { FFMPEG, run } from './host.ts'

/** `text`: what to write beside it when it is published, by language · `post`: its turn · `at`: where its cover is, 0..1 */
export interface Film { name: string; file: string; about?: string; chapter?: string; code?: string; title?: string; text?: Record<string, string>; post?: number; at?: number }
export interface Packed { name: string; about: string; chapter: string; code?: string; title?: string; text?: Record<string, string>; post?: number; src: string; poster: string; dur: number; w: number; h: number }
const probe = async (file: string) => { // ffmpeg talks about its input on stderr and fails without an output
  const text = await run(FFMPEG, ['-hide_banner', '-i', file]).then(String, e => String(e.message)), d = text.match(/Duration: (\d+):(\d+):([\d.]+)/), s = text.match(/Video:.*?(\d{2,5})x(\d{2,5})/)
  return { dur: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0, w: +(s?.[1] ?? 1080), h: +(s?.[2] ?? 1920) }
}

/** `size`: short side of the films inside the pack (0 = copy them as they are) · `one`: everything inside this single page, and `out` is only where the small films are kept */
export async function pack(films: Film[], out: string, o: { title: string; size: number; one?: string; zip?: boolean; onFilm?: (p: Packed) => void }) {
  const old = path.join(out, 'index.html'); if (!o.one && fs.existsSync(out) && fs.readdirSync(out).length && !fs.existsSync(old)) throw new Error(`${out} has something else in it`)
  fs.mkdirSync(path.join(out, 'films'), { recursive: true }); const list: Packed[] = [], keep = new Set<string>()
  for (const f of films) {
    const p = await probe(f.file), src = `films/${f.name}.mp4`, poster = `films/${f.name}.jpg`, k = o.size && Math.min(1, o.size / Math.min(p.w, p.h)), e = (x: number) => Math.round(x * k / 2) * 2, to = path.join(out, src), stamp = fs.statSync(f.file).mtime
    keep.add(path.basename(src)).add(path.basename(poster)).add(`.${f.name}.at`)
    const face = path.join(out, poster), was = JSON.stringify(f.at ?? null), mark = path.join(out, 'films', `.${f.name}.at`), moved = f.at !== undefined && !(fs.existsSync(mark) && fs.readFileSync(mark, 'utf8') === was)
    if (!fs.existsSync(to) || Math.abs(fs.statSync(to).mtimeMs - stamp.getTime()) > 1500) { // only what has changed
      if (!k && /\.mp4$/i.test(f.file)) fs.copyFileSync(f.file, to); else await run(FFMPEG, ['-v', 'error', '-y', '-i', f.file, '-vf', k ? `scale=${e(p.w)}:${e(p.h)}:flags=lanczos` : 'null', '-c:v', 'libx264', '-preset', 'medium', '-crf', o.one ? '27' : '23', '-maxrate', o.one ? '1400k' : '7M', '-bufsize', o.one ? '4M' : '14M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', o.one ? '96k' : '160k', '-movflags', '+faststart', to])
      if (f.at === undefined) await run(FFMPEG, ['-v', 'error', '-y', '-ss', String(p.dur * 0.12), '-i', to, '-vf', 'fps=4,thumbnail=n=60,scale=400:-2', '-frames:v', '1', '-q:v', '4', face])
      else fs.rmSync(face, { force: true })
      fs.utimesSync(to, stamp, stamp)
    }
    if (f.at !== undefined && (moved || !fs.existsSync(face))) { await run(FFMPEG, ['-v', 'error', '-y', '-ss', String(p.dur * f.at), '-i', to, '-vf', 'scale=400:-2', '-frames:v', '1', '-q:v', '4', face]); fs.writeFileSync(mark, was) }
    // the pictures are in the page itself: they show even where the folder does not follow it
    const r = { name: f.name, about: f.about ?? '', chapter: f.chapter ?? '', code: f.code, title: f.title, text: f.text, post: f.post, src: o.one ? '' : src, poster: `data:image/jpeg;base64,${fs.readFileSync(path.join(out, poster)).toString('base64')}`, ...p }; list.push(r); o.onFilm?.(r)
  }
  for (const f of fs.readdirSync(path.join(out, 'films'))) if (!keep.has(f)) fs.rmSync(path.join(out, 'films', f))
  const font = (w: number) => `data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, `assets/fonts/inconsolata-latin-${w}-normal.woff2`)).toString('base64')}`
  const safe = (x: any) => JSON.stringify(x).replace(/</g, '\\u003c')
  const page = fs.readFileSync(path.join(ROOT, 'src/node/pack.html'), 'utf8').replace('/*DATA*/', () => `const TITLE = ${safe(o.title)}, FOLDER = ${safe(path.basename(out))}, ONE = ${!!o.one}, FILMS = ${safe(list)}`).replace('FONT400', () => font(400)).replace('FONT500', () => font(500)).replace('<title></title>', () => `<title>${o.title.replace(/[&<]/g, c => (c === '&' ? '&amp;' : '&lt;'))}</title>`)
  if (o.one) { // the films after the page, as text: it shows at once, they arrive
    const part = `${o.one}.part`, fd = fs.openSync(part, 'w'), cut = page.lastIndexOf('</body>'); fs.writeSync(fd, page.slice(0, cut)); list.forEach((f, i) => fs.writeSync(fd, `<script type="text/plain" id="f${i}">${fs.readFileSync(path.join(out, 'films', `${f.name}.mp4`)).toString('base64')}</script>\n`)); fs.writeSync(fd, page.slice(cut)); fs.closeSync(fd); fs.renameSync(part, o.one)
    return { out: o.one, page: o.one, zip: '', bytes: fs.statSync(o.one).size, films: list }
  }
  fs.writeFileSync(old, page); if (o.zip === false) return { out, page: old, zip: '', bytes: list.reduce((s, f) => s + fs.statSync(path.join(out, f.src)).size, 0), films: list }
  const zip = `${out}.zip`, n = zipFolder(out, zip); return { out, page: old, zip, bytes: n, films: list }
}

/** a zip without compression (films do not shrink), written piece by piece */
export function zipFolder(dir: string, out: string): number {
  const root = path.basename(dir), files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter(f => fs.statSync(path.join(dir, f)).isFile() && !path.basename(f).startsWith('.')).sort(), part = `${out}.part`, fd = fs.openSync(part, 'w'), central: Buffer[] = []; let at = 0
  const put = (b: Buffer) => { fs.writeSync(fd, b); at += b.length }
  for (const f of files) {
    const data = fs.readFileSync(path.join(dir, f)), name = Buffer.from(`${root}/${f.split(path.sep).join('/')}`), m = fs.statSync(path.join(dir, f)).mtime, h = Buffer.alloc(26), where = at
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE((m.getHours() << 11) | (m.getMinutes() << 5) | (m.getSeconds() >> 1), 6); h.writeUInt16LE(((m.getFullYear() - 1980) << 9) | ((m.getMonth() + 1) << 5) | m.getDate(), 8)
    h.writeUInt32LE(crc32(data), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(data.length, 18); h.writeUInt16LE(name.length, 22)
    put(Buffer.concat([Buffer.from('PK\x03\x04'), h, name])); put(data)
    const c = Buffer.alloc(46); c.write('PK\x01\x02', 0, 'latin1'); c.writeUInt16LE(20, 4); h.copy(c, 6); c.writeUInt32LE(where, 42); central.push(c, name)
  }
  const c = Buffer.concat(central), start = at, end = Buffer.alloc(22); end.write('PK\x05\x06', 0, 'latin1'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(c.length, 12); end.writeUInt32LE(start, 16)
  if (start + c.length > 0xffffffff) { fs.closeSync(fd); fs.rmSync(part); throw new Error('more than 4 GB: pack fewer films') }
  put(c); put(end); fs.closeSync(fd); fs.renameSync(part, out); return at
}
