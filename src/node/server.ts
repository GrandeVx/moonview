// `moon ui`: the studio server. Vite serves the browser app and the very same core; a small JSON API reads and writes
// scenes/, runs `moon render` as child processes and pushes every change on disk to the browser (SSE).
// It writes files, so it only listens on 127.0.0.1 and refuses anything that is not its own page.
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { pipeline } from 'node:stream/promises'
import { spawn, type ChildProcess } from 'node:child_process'
import { createServer as createVite, parseSync, type Plugin, type ViteDevServer } from 'vite'
import { FORMATS, MoonError } from '../core/index.ts'
import { ROOT } from './root.ts'
import * as Cache from './cache.ts'
import { cutFile, infoOf, kindOf, listMedia, lookFile, findMedia, freeName, packVideo } from './media.ts'
import { ensure, soundFile, claim, release, posters, discard, rename, outputs } from './home.ts'

const { home: HOME, scenes: SCENES, out: OUT, media: MEDIAS } = ensure()
const UI = path.join(ROOT, 'src/ui'), CORE = path.join(ROOT, 'src/core')
const MIME: Record<string, string> = { jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', html: 'text/html; charset=utf-8', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg', aif: 'audio/aiff', aiff: 'audio/aiff' }
const extOf = (f: string) => path.extname(f).slice(1).toLowerCase()

const writable = (d: string) => { try { fs.accessSync(d, fs.constants.W_OK); return true } catch { return false } }
class Http extends Error { status: number; constructor(status: number, m: string) { super(m); this.status = status } }

/** a bare file name inside `dir`, never a path; symlinks may not lead out of it */
function inside(dir: string, name: unknown, ext = ''): string {
  if (typeof name !== 'string' || !/^[\w][\w .()+-]*$/.test(name) || name.includes('..')) throw new Http(400, `invalid name "${name}"`)
  const p = path.join(dir, name + ext)
  if (path.dirname(p) !== dir) throw new Http(400, 'outside the project')
  if (fs.existsSync(p) && path.dirname(fs.realpathSync(p)) !== fs.realpathSync(dir)) throw new Http(400, 'outside the project')
  return p
}
/** a film, maybe in a folder of `out/` */
const filmPath = (name: unknown) => { const [d, f, ...more] = String(name).split('/'); return f && !more.length ? inside(inside(OUT, d), f) : inside(OUT, name) }
const scenePath = (name: unknown) => inside(SCENES, name, '.js')

// ---- scenes and files ------------------------------------------------------------------------------------------------
export interface SceneInfo { name: string; title?: string; /** first line of the file */ about?: string; duration?: number; format?: string; /** cut from other scenes */ film?: boolean; mtime: number }
/** what the browser learned by actually running a scene (computed durations, sequences) */
const learned = new Map<string, Partial<SceneInfo>>()
function listScenes(): SceneInfo[] {
  if (!fs.existsSync(SCENES)) return []
  return fs.readdirSync(SCENES).filter(f => f.endsWith('.js') && !/^[_.]/.test(f)).flatMap(f => {
    const name = f.slice(0, -3)
    try {
      const p = path.join(SCENES, f), mtime = fs.statSync(p).mtimeMs, src = fs.readFileSync(p, 'utf8'), body = src.slice(Math.max(0, src.lastIndexOf('export default')))
      const about = src.match(/^\/\/ ?(.*)/)?.[1], title = body.match(/\btitle\s*:\s*(['"`])(.*?)\1/)?.[2], dur = body.match(/\bduration\s*:\s*([\w.]+)\s*[,}\n]/)?.[1], duration = dur && /^[a-z_]/i.test(dur) ? src.match(new RegExp(`\\b${dur}\\s*=\\s*([\\d.]+)\\s*(?:[,;\\n]|//)`))?.[1] : dur, format = body.match(/\bformat\s*:\s*['"]([^'"]+)/)?.[1]
      return [{ name, title, about, duration: duration ? Number(duration) : undefined, format, ...(/\bexport default sequence\(/.test(src) ? { film: true } : {}), mtime, ...learned.get(name) }]
    } catch { return [] }
  }).sort((a, b) => b.mtime - a.mtime)
}
const listOutputs = () => outputs().map(({ path: _, ...o }) => o)
function writeAtomic(p: string, s: string) { const tmp = `${p}.${process.pid}.tmp`; fs.writeFileSync(tmp, s); fs.renameSync(tmp, p) }

function sendFile(req: IncomingMessage, res: ServerResponse, p: string, download = false) {
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new Http(404, `not found: ${path.basename(p)}`)
  const { size, mtimeMs } = fs.statSync(p), h: Record<string, string | number> = { 'content-type': MIME[extOf(p)] ?? 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'no-cache', etag: `"${size}-${mtimeMs}"` }
  if (download) h['content-disposition'] = `attachment; filename="${path.basename(p)}"`
  const m = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/)
  if (!m || (!m[1] && !m[2])) { res.writeHead(200, { ...h, 'content-length': size }); if (req.method === 'HEAD' || !size) return void res.end(); return void fs.createReadStream(p).on('error', () => res.destroy()).pipe(res) }
  const a = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), b = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1
  if (a > b || a >= size) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return void res.end() }
  res.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1 })
  fs.createReadStream(p, { start: a, end: b }).on('error', () => res.destroy()).pipe(res)
}

// ---- render queue ----------------------------------------------------------------------------------------------------
export interface Job { id: number; scene: string; file: string; format: string; state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'; done: number; total: number; fps: number; eta: number; ms?: number; error?: string }
class Queue {
  jobs: Job[] = []; private args = new Map<number, string[]>(); private child?: ChildProcess; private id = 0; private tell: () => void
  constructor(tell: () => void) { this.tell = tell }
  add(o: any): Job {
    if (!fs.existsSync(scenePath(o.scene))) throw new Http(404, `no scene "${o.scene}"`)
    const n = (k: string, lo: number, hi: number) => { if (o[k] === undefined || o[k] === null) return; const x = Number(o[k]); if (!(x >= lo && x <= hi)) throw new Http(400, `${k}: ${o[k]} is out of range`); return x }
    const format = String(o.format ?? '9:16'), ext = String(o.ext ?? 'mp4')
    if (!FORMATS[format] && !/^\d{2,4}x\d{2,4}$/.test(format)) throw new Http(400, `unknown format ${format}`)
    if (!['mp4', 'mov', 'gif'].includes(ext)) throw new Http(400, `unknown file type ${ext}`)
    const scale = n('scale', 0.05, 4) ?? 1, size = (FORMATS[format] ?? format.split('x').map(Number)).map(x => Math.round(x * scale / 2) * 2).join('x')
    const flags = { format, scale, quality: n('quality', 0.01, 64), fps: n('fps', 1, 240), from: n('from', 0, 1e5), to: n('to', 0, 1e5) }
    const taken = (f: string) => fs.existsSync(path.join(OUT, f)) || this.jobs.some(j => j.file === f && j.state !== 'cancelled' && j.state !== 'failed')
    let k = 1, file: string; do file = `${o.scene}-${size}-${String(k++).padStart(2, '0')}.${ext}`; while (taken(file))
    const job: Job = { id: ++this.id, scene: o.scene, file, format, state: 'queued', done: 0, total: 0, fps: 0, eta: 0 }
    this.args.set(job.id, Object.entries(flags).flatMap(([k, v]) => (v === undefined ? [] : [`--${k}`, String(v)])))
    this.jobs.unshift(job); this.jobs.length = Math.min(this.jobs.length, 30); this.tell(); this.next(); return job
  }
  cancel(id: number) {
    const j = this.jobs.find(j => j.id === id); if (!j) throw new Http(404, 'no such job')
    if (j.state === 'running') { j.state = 'cancelled'; this.child?.kill('SIGTERM') } else if (j.state === 'queued') j.state = 'cancelled'
    this.tell()
  }
  private next() {
    if (this.child) return
    const j = this.jobs.findLast(j => j.state === 'queued'); if (!j) return
    fs.mkdirSync(OUT, { recursive: true })
    const tmp = path.join(OUT, `.job-${process.pid}-${j.id}.${extOf(j.file)}`), t0 = Date.now(); let out = '', err = '', line = '', last = 0
    j.state = 'running'; this.tell()
    const c = (this.child = spawn(process.execPath, [path.join(ROOT, 'bin/moon.mjs'), 'render', scenePath(j.scene), '--json', '-o', tmp, ...this.args.get(j.id)!], { cwd: ROOT, env: { ...process.env, MOON_PROGRESS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }))
    c.stdout!.on('data', d => (out += d))
    c.stderr!.on('data', d => {
      line += d; const ls = line.split('\n'); line = ls.pop()!
      for (const l of ls) { try { const p = JSON.parse(l).progress; Object.assign(j, p); if (Date.now() - last > 120) { last = Date.now(); this.tell() } } catch { err += l + '\n' } }
    })
    let over = false
    const end = (code: number | null, why = '') => {
      if (over) return; over = true
      this.child = undefined; j.ms = Date.now() - t0
      if (j.state === 'running') {
        const r = out.trim().split('\n').findLast(l => l.startsWith('{')); let res: any = {}; try { res = JSON.parse(r ?? '{}') } catch {}
        if (code === 0 && fs.existsSync(tmp)) { fs.renameSync(tmp, path.join(OUT, j.file)); j.state = 'done'; j.done = j.total || res.frames }
        else { j.state = 'failed'; j.error = why || res.error || (err + line).trim() || `render stopped (${code})` }
      }
      fs.rmSync(tmp, { force: true }); this.args.delete(j.id); this.tell(); this.next()
    }
    c.on('error', e => end(1, e.message)); c.on('close', code => end(code))
  }
  stop() { for (const j of this.jobs) if (j.state === 'queued') j.state = 'cancelled'; this.child?.kill('SIGTERM') }
}

// ---- server ----------------------------------------------------------------------------------------------------------
/** `/@scene/name.js?n=…` → the scene and the core it was linked against, always the same instance */
const scenePlugin = (): Plugin => ({
  name: 'moon', enforce: 'pre',
  resolveId: id => (id.startsWith('/@scene/') ? '\0' + id : null),
  load(id) {
    if (!id.startsWith('\0/@scene/')) return
    const [name, q] = id.slice(9).split('?')
    return `import * as core from 'moonview'\nimport * as scene from ${JSON.stringify(`/@fs${SCENES}/${name}?${q ?? ''}`)}\nexport { core, scene }`
  },
})

export async function serve(o: { port?: number; scene?: string }) {
  fs.mkdirSync(SCENES, { recursive: true })
  let vite!: ViteDevServer
  const clients = new Set<ServerResponse>()
  const push = (type: string, data: any) => { const s = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(s) }
  // pictures of the projects: `moon posters` in a child, one at a time, only when someone looks
  const failed = new Map<string, { error: string; mtime: number }>(); let painter: ChildProcess | undefined
  const posterState = () => { const have = posters(); return Object.fromEntries(listScenes().map(s => { const p = have.get(s.name), f = failed.get(s.name); return [s.name, f && f.mtime === s.mtime ? { error: f.error } : p ? { v: p.mtime } : {}] })) }
  const paint = () => {
    const have = posters(), todo = listScenes().filter(s => (have.get(s.name)?.mtime ?? 0) < s.mtime && failed.get(s.name)?.mtime !== s.mtime); if (painter || !todo.length) return
    const at = new Map(todo.map(s => [s.name, s.mtime])); let line = '', told = 0
    const c = (painter = spawn(process.execPath, [path.join(ROOT, 'bin/moon.mjs'), 'posters', ...at.keys(), '--json'], { stdio: ['ignore', 'pipe', 'ignore'] }))
    c.stdout!.on('data', d => { line += d; const ls = line.split('\n'); line = ls.pop()!; for (const l of ls) { let r: any; try { r = JSON.parse(l) } catch { continue } if (!r.name) continue; told++; if (r.error) failed.set(r.name, { error: r.error, mtime: at.get(r.name)! }); else failed.delete(r.name); push('posters', posterState()) } })
    c.on('error', () => { painter = undefined }); c.on('close', () => { painter = undefined; if (told) paint() }) // scenes saved meanwhile
  }
  // pictures and videos: a new one is looked at by `moon look` in a child, one at a time; scenes that use it follow
  const toLook: string[] = []; let looker: ChildProcess | undefined
  const tellMedia = (changed: string[] = []) => push('media', { list: listMedia(), looking: toLook, changed })
  const lookNext = () => {
    if (looker || !toLook.length) return
    const end = () => { if (!looker) return; looker = undefined; toLook.shift(); tellMedia(); lookNext() }
    looker = spawn(process.execPath, [path.join(ROOT, 'bin/moon.mjs'), 'look', path.join(MEDIAS, toLook[0]), '--json'], { stdio: 'ignore' }); looker.on('error', end); looker.on('close', end)
  }
  fs.mkdirSync(MEDIAS, { recursive: true }); const news = new Set<string>(); let mt: any
  const mediaWatch = fs.watch(MEDIAS, { recursive: true }, (_, f) => { // the marks are written last: depth and cut-out are there by then
    const rel = String(f ?? ''), n = rel.startsWith(`.look${path.sep}`) ? (rel.endsWith('.json') ? rel.slice(6, -5) : '') : rel; if (!n || n.startsWith('.') || !kindOf(n)) return
    news.add(n); clearTimeout(mt); mt = setTimeout(() => { tellMedia([...news]); news.clear() }, 250)
  })
  const queue = new Queue(() => { push('jobs', queue.jobs) })
  vite = await createVite({
    configFile: false, root: UI, cacheDir: path.join(writable(path.join(ROOT, 'node_modules')) ? path.join(ROOT, 'node_modules') : path.join(HOME, '.moon'), '.vite-moon'), logLevel: 'error', clearScreen: false, appType: 'custom', publicDir: false,
    resolve: { alias: { moonview: path.join(CORE, 'index.ts') } }, plugins: [scenePlugin()],
    server: { middlewareMode: true, hmr: false, ws: false, fs: { allow: [ROOT, HOME] }, watch: { ignored: ['**/out/**', '**/*.tmp'] } },
    optimizeDeps: { entries: [], include: ['@codemirror/state', '@codemirror/view', '@codemirror/lang-javascript', '@codemirror/commands', '@codemirror/search', '@codemirror/language', '@codemirror/autocomplete', '@lezer/highlight', '@lezer/common'] },
  })

  // disk → browser. Changed modules get a new timestamp so the next import() of the scene relinks only what changed.
  vite.watcher.add([SCENES, CORE])
  const pending = new Set<string>(); let timer: any
  const changed = (file: string) => {
    if (!file.startsWith(SCENES + path.sep) && !file.startsWith(CORE + path.sep)) return
    const g = vite.environments.client.moduleGraph
    for (const m of g.getModulesByFile(file.replaceAll('\\', '/')) ?? []) g.invalidateModule(m, new Set(), Date.now(), true)
    pending.add(file); clearTimeout(timer); timer = setTimeout(flush, 60)
  }
  const flush = () => {
    const files = [...pending]; pending.clear()
    for (const f of files) if (path.dirname(f) === SCENES && f.endsWith('.js')) learned.delete(path.basename(f, '.js'))
    push('files', { scenes: files.filter(f => f.startsWith(SCENES)).map(f => path.relative(SCENES, f).replace(/\.js$/, '')), core: files.some(f => f.startsWith(CORE)) })
    push('scenes', listScenes())
  }
  vite.watcher.on('change', changed).on('add', changed).on('unlink', changed)
  fs.mkdirSync(OUT, { recursive: true })
  let ot: any; const outWatch = fs.watch(OUT, { recursive: true }, () => { clearTimeout(ot); ot = setTimeout(() => push('outputs', listOutputs()), 150) })

  const body = async (req: IncomingMessage) => {
    if (!/^application\/json/.test(req.headers['content-type'] ?? '')) throw new Http(415, 'expected JSON')
    const parts: Buffer[] = []; let n = 0; for await (const c of req) { n += (c as Buffer).length; if (n > 8e6) throw new Http(413, 'too large'); parts.push(c as Buffer) }
    try { return JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { throw new Http(400, 'malformed JSON') }
  }
  let port = o.port ?? 4848
  const guard = (req: IncomingMessage) => {
    const own = [`127.0.0.1:${port}`, `localhost:${port}`], { host, origin } = req.headers, site = req.headers['sec-fetch-site']
    if (!own.includes(host ?? '')) throw new Http(403, 'unknown host')
    if (origin && !own.some(h => origin === `http://${h}`)) throw new Http(403, 'cross-origin request refused')
    // opening the page from a link elsewhere is fine, reading or driving the API from there is not
    if (site && site !== 'same-origin' && site !== 'none' && !(req.headers['sec-fetch-mode'] === 'navigate' && req.method === 'GET' && (req.url === '/' || req.url!.startsWith('/?')))) throw new Http(403, 'cross-origin request refused')
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<any> {
    const [, , what, arg] = url.pathname.split('/').map(decodeURIComponent), key = `${req.method} ${what}`
    switch (key) {
      case 'GET events':
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
        clients.add(res); req.on('close', () => clients.delete(res))
        for (const [t, d] of [['scenes', listScenes()], ['outputs', listOutputs()], ['jobs', queue.jobs], ['posters', posterState()], ['media', { list: listMedia(), looking: toLook, changed: [] }]] as const) res.write(`event: ${t}\ndata: ${JSON.stringify(d)}\n\n`)
        return
      case 'GET status': return { pid: process.pid, url: `http://127.0.0.1:${port}/`, home: HOME, clients: clients.size, jobs: queue.jobs }
      case 'POST show': { const b = await body(req); if (b.scene !== undefined && !fs.existsSync(scenePath(b.scene))) throw new Http(404, `no scene "${b.scene}"`); push('show', b); return { clients: clients.size } }
      case 'GET scenes': return listScenes()
      case 'GET scene': { const p = scenePath(arg); if (!fs.existsSync(p)) throw new Http(404, `no scene "${arg}"`); return { name: arg, source: fs.readFileSync(p, 'utf8') } }
      case 'PUT scene': { const b = await body(req); if (typeof b.source !== 'string') throw new Http(400, 'source missing'); const p = scenePath(arg); writeAtomic(p, b.source); changed(p); return { ok: true } }
      case 'POST create': { const b = await body(req), p = scenePath(b.name); if (fs.existsSync(p)) throw new Http(409, `"${b.name}" already exists`); fs.writeFileSync(p, b.from ? fs.readFileSync(scenePath(b.from), 'utf8') : String(b.source ?? ''), { flag: 'wx' }); return { ok: true } }
      case 'POST posters': paint(); return { ok: true }
      case 'GET poster': { const p = posters().get(String(arg)); if (!p) throw new Http(404, 'no picture yet'); return sendFile(req, res, p.path) }
      case 'POST trash': { const p = scenePath((await body(req)).name); if (!fs.existsSync(p)) throw new Http(404, 'the project is gone'); discard(p); changed(p); return { ok: true } }
      case 'POST folder': spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [HOME], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); return { ok: true }
      case 'POST rename': { const b = await body(req), a = scenePath(b.from), p = scenePath(b.to); if (!fs.existsSync(a)) throw new Http(404, `no scene "${b.from}"`); if (fs.existsSync(p)) throw new Http(409, `"${b.to}" already exists`); return { films: rename(b.from, b.to) } }
      case 'POST montage': { const b = await body(req), M = await import('./montage.ts'); if (typeof b.source !== 'string') throw new Http(400, 'source missing'); const source = b.op ? M.edit(b.source, b.op, n => n !== b.name && fs.existsSync(scenePath(n))) : b.source; return { source, ...M.read(source) } }
      case 'POST film': { const b = await body(req), p = scenePath(b.name), M = await import('./montage.ts'); if (fs.existsSync(p)) throw new Http(409, `"${b.name}" already exists`); fs.writeFileSync(p, M.film(b.scenes, {}, n => fs.existsSync(scenePath(n))), { flag: 'wx' }); return { ok: true } }
      case 'POST meta': { const b = await body(req); if (fs.existsSync(scenePath(b.name))) { learned.set(b.name, { title: b.title, duration: b.duration, format: b.format }); push('scenes', listScenes()) } return { ok: true } }
      case 'GET diagnose': { // why did import() fail? the browser is not told, the transformer knows
        const p = scenePath(arg), src = fs.readFileSync(p, 'utf8'), bad = parseSync(p, src).errors[0]
        if (bad) {
          const at = bad.labels?.[0]?.start ?? 0, line = src.slice(0, at).split('\n').length, column = at - src.lastIndexOf('\n', at - 1), ls = src.split('\n')
          const ex = [line - 1, line, line + 1].filter(i => i >= 1 && i <= ls.length).map(i => `${i === line ? '>' : ' '} ${String(i).padStart(4)} | ${ls[i - 1]}${i === line ? `\n       | ${' '.repeat(Math.max(0, column - 1))}^` : ''}`)
          return { ok: false, line, column, message: `${bad.message}\n${ex.join('\n')}` }
        }
        try { await vite.environments.client.transformRequest(`/@fs${p}?n=d${Date.now()}`); return { ok: true } } catch (e: any) { return { ok: false, message: String(e.message).replaceAll(HOME + '/', '').replaceAll(ROOT + '/', '').replace(/\x1b\[[0-9;]*m/g, ''), line: e.loc?.line, column: e.loc?.column } }
      }
      case 'GET audio': { const f = url.searchParams.get('file') ?? ''; if (!(MIME[extOf(f)] ?? '').startsWith('audio/') && !['mp4', 'mov'].includes(extOf(f))) throw new Http(400, 'not an audio file'); return sendFile(req, res, soundFile(f, SCENES)) }
      case 'GET media-info': return infoOf(await findMedia(url.searchParams.get('file') ?? '', SCENES))
      case 'GET media': {
        const g = url.searchParams, p = await findMedia(g.get('file') ?? '', SCENES), part = g.get('part'), n = (k: string) => (g.has(k) ? Number(g.get(k)) : undefined)
        if (part === 'depth' || part === 'cut') return sendFile(req, res, part === 'cut' ? cutFile(p) : lookFile(p, 'depth.png'))
        if (kindOf(p) !== 'video') return sendFile(req, res, p)
        const b = await packVideo(p, { size: n('size'), fps: n('fps'), from: n('from'), dur: n('dur') }); res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': b.length }); res.end(b); return
      }
      case 'PUT media': {
        if (req.headers['content-type'] !== 'application/octet-stream') throw new Http(415, 'expected bytes'); const kind = kindOf(String(arg)); if (!kind) throw new Http(400, `${arg}: pictures jpg png webp avif, videos mp4 mov webm gif, scans stl ply obj glb`)
        if (Number(req.headers['content-length'] ?? 0) > 2e9) throw new Http(413, 'larger than 2 GB')
        const tmp = path.join(MEDIAS, `.up-${process.pid}-${Date.now()}-${Math.floor(performance.now() * 1000) % 1e6}`); try { await pipeline(req, fs.createWriteStream(tmp, { flags: 'wx' })) } catch (e) { fs.rmSync(tmp, { force: true }); throw e }
        const to = freeName(String(arg)); fs.renameSync(tmp, to); const file = path.basename(to); if (kind !== 'scan') { toLook.push(file); lookNext() } tellMedia(); return { file }
      }
      case 'GET cache': { if (!Cache.KEY.test(arg)) throw new Http(400, 'not a key'); const p = Cache.enabled() && Cache.find(arg); if (p) return sendFile(req, res, p); res.writeHead(204); res.end(); return }
      case 'PUT cache': {
        if (!Cache.KEY.test(arg)) throw new Http(400, 'not a key'); if (req.headers['content-type'] !== 'application/octet-stream') throw new Http(415, 'expected bytes')
        if (!Cache.enabled()) { req.resume(); return { ok: false } }
        const r = Cache.room(arg); try { await pipeline(req, fs.createWriteStream(r.tmp)); r.keep() } catch (e) { r.drop(); throw e } return { ok: true }
      }
      case 'GET out': return sendFile(req, res, filmPath(arg), url.searchParams.has('download'))
      case 'POST reveal': { const p = filmPath((await body(req)).file); if (!fs.existsSync(p)) throw new Http(404, 'file is gone'); const [c, a] = process.platform === 'darwin' ? ['open', ['-R', p]] : process.platform === 'win32' ? ['explorer', [`/select,${p}`]] : ['xdg-open', [OUT]]; spawn(c as string, a as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); return { ok: true } }
      case 'POST render': return queue.add(await body(req))
      case 'DELETE render': queue.cancel(Number(arg)); return { ok: true }
    }
    throw new Http(404, `no such endpoint: ${key}`)
  }

  const server = http.createServer(async (req, res) => {
    try {
      guard(req)
      const url = new URL(req.url!, 'http://x')
      res.setHeader('cross-origin-resource-policy', 'same-origin'); res.setHeader('x-frame-options', 'DENY'); res.setHeader('x-content-type-options', 'nosniff')
      if (url.pathname.startsWith('/api/')) { const r = await api(req, res, url); if (r !== undefined) { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(r)) } return }
      if (url.pathname === '/') { res.writeHead(200, { 'content-type': MIME.html, 'cache-control': 'no-store' }); return void res.end(fs.readFileSync(path.join(UI, 'index.html'), 'utf8').replace('__MOON__', JSON.stringify({ scene: o.scene ?? null, home: HOME.replace(os.homedir(), '~') }).replaceAll('<', '\\u003c'))) }
      if (url.pathname === '/style.css') return sendFile(req, res, path.join(UI, 'style.css'))
      if (url.pathname === '/icon.svg') return sendFile(req, res, path.join(ROOT, 'assets/icon.svg'))
      if (url.pathname.startsWith('/fonts/')) return sendFile(req, res, inside(path.join(ROOT, 'assets/fonts'), url.pathname.slice(7)))
      vite.middlewares(req, res, () => { res.writeHead(404); res.end() })
    } catch (e: any) {
      if (res.headersSent) return void res.destroy()
      res.writeHead(e.status ?? (e instanceof MoonError ? 400 : 500), { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message }))
    }
  })
  for (let tries = 0; ; tries++) {
    try { await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => { server.off('error', no); ok() }) }); break }
    catch (e: any) { if (e.code !== 'EADDRINUSE' || o.port || tries > 20) throw e.code === 'EADDRINUSE' ? new MoonError(`port ${port} is in use`) : e; port++ }
  }
  let closing = false
  const close = async () => { if (closing) return; closing = true; release(); painter?.kill(); looker?.kill(); mediaWatch.close(); queue.stop(); outWatch.close(); for (const c of clients) c.end(); server.close(); server.closeAllConnections(); await vite.close() }
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => { close().finally(() => process.exit(0)) })
  const url = `http://127.0.0.1:${port}/`; claim(url)
  return { url, close }
}
