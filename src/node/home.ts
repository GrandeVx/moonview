// The instance: one folder that holds everything the user makes (scenes, sounds, films, settings), apart from the program.
// ~/MoonView by default; `--home <dir>` or MOON_HOME choose another one.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { ROOT } from './root.ts'
import { MoonError } from '../core/index.ts'

const DEFAULT = path.join(os.homedir(), 'MoonView')
const untilde = (p: string) => p.replace(/^~(?=\/|$)/, os.homedir())
export const home = () => path.resolve(untilde(process.env.MOON_HOME || DEFAULT))
export const dirs = () => { const h = home(); return { home: h, scenes: path.join(h, 'scenes'), sounds: path.join(h, 'sounds'), media: path.join(h, 'media'), out: path.join(h, 'out'), state: path.join(h, '.moon'), config: path.join(h, 'moon.json') } }

const NOTE = `# MoonView instance
Films live here as code. Everything is done with the \`moon\` command, from any folder; add \`--json\` for machine-readable output.
- \`scenes/\` one file per film · \`sounds/\` music that scenes name in \`audio: { file: 'track.mp3' }\` · \`media/\` pictures, videos and 3D scans for \`await media('david.jpg')\` · \`out/\` rendered films and stills · \`moon.json\` defaults
- Start with \`moon help\`, \`moon docs craft\`, \`moon docs scene\`. The loop: \`moon new x\` → write \`scenes/x.js\` → \`moon check x\` → \`moon sheet x\` (look at the PNG) → \`moon render x\`.
- Pictures: \`moon media add photo.jpg\`, \`moon look photo.jpg\` finds eyes, depth and cut-out (\`moon docs media\`).
- Several scenes in one film: \`moon new film --shots a,b,c\`, then \`moon cut film\` (\`moon docs sequence\`).
- If the studio is open, saving a scene updates the picture live; \`moon show x -t 3\` points it at a scene.
`
/** make an instance folder. Never overwrites; the gallery is copied only into a new one */
export function init(dir: string): boolean {
  const h = path.resolve(untilde(dir)), scenes = path.join(h, 'scenes'), fresh = !fs.existsSync(scenes)
  for (const d of ['scenes', 'sounds', 'media', 'out']) fs.mkdirSync(path.join(h, d), { recursive: true })
  if (fresh) for (const f of gallery()) fs.copyFileSync(path.join(ROOT, 'scenes', `${f}.js`), path.join(scenes, `${f}.js`))
  for (const [f, s] of [['moon.json', '{}\n'], ['CLAUDE.md', NOTE]]) if (!fs.existsSync(path.join(h, f))) fs.writeFileSync(path.join(h, f), s)
  return fresh
}
export const gallery = () => fs.readdirSync(path.join(ROOT, 'scenes')).filter(f => /^[^_.].*\.js$/.test(f)).map(f => f.slice(0, -3))
/** the default instance appears by itself; one that was asked for by name must exist, or a typo would create it */
export function ensure() {
  const h = home()
  if (!fs.existsSync(path.join(h, 'scenes'))) {
    if (h !== DEFAULT) throw new MoonError(`no MoonView folder at ${h}\ncreate it with: moon init ${h}`)
    init(h); console.error(`created ${h}`)
  }
  process.env.MOON_HOME = fs.realpathSync(h); return dirs()
}

// ---- names → files ----
const isFile = (p: string) => { try { return fs.statSync(p).isFile() } catch { return false } }
/** a path, or the name of a scene in the instance */
export function sceneFile(name: string): string {
  const d = dirs(), bare = !/[\\/]/.test(name) && !name.endsWith('.js'), local = [name, `${name}.js`].map(f => path.resolve(untilde(f))), own = [path.join(d.scenes, name), path.join(d.scenes, `${name}.js`)]
  const p = (bare ? [...own, ...local] : [...local, ...own]).find(isFile); if (p) return p
  throw new MoonError(`scene not found: ${name}   (moon list shows the scenes in ${d.scenes})`)
}
/** audio named by a scene: next to `base`, or in sounds/ */
export function soundFile(file: string, base: string): string { const p = path.resolve(base, untilde(file)), q = path.join(dirs().sounds, file); return !isFile(p) && isFile(q) ? q : p }
export const validName = (n: string) => { const s = n?.replace(/\.js$/, ''); if (!s || !/^[a-z0-9][\w-]*$/i.test(s)) throw new MoonError(`"${n ?? ''}" is not a scene name: letters, digits, - and _`); return s }
export const MEDIA = /\.(mp4|mov|gif|png)$/i
/** what was rendered, newest first; folders made by hand inside `out/` count too (one level, but not packs): `file` is then `folder/name` */
export function outputs() {
  const { out } = dirs(), of = (d: string) => { try { return fs.readdirSync(path.join(out, d), { withFileTypes: true }).filter(e => !e.name.startsWith('.')) } catch { return [] } }, top = of('')
  const folders = top.filter(e => e.isDirectory() && !fs.existsSync(path.join(out, e.name, 'index.html'))).map(e => e.name)
  return ['', ...folders].flatMap(d => (d ? of(d) : top).filter(e => e.isFile() && MEDIA.test(e.name)).flatMap(e => { const file = d ? `${d}/${e.name}` : e.name, p = path.join(out, file); try { const s = fs.statSync(p); return [{ file, path: p, size: s.size, mtime: s.mtimeMs }] } catch { return [] } })).sort((a, b) => b.mtime - a.mtime)
}
/** a rendered file by exact name, or the newest film (else still) of a scene */
export function outputOf(name: string) {
  const all = outputs(), base = (o: { file: string }) => path.basename(o.file), exact = all.find(o => o.file === name) ?? all.find(o => base(o) === name); if (exact) return exact
  const others = fs.readdirSync(dirs().scenes).map(f => f.replace(/\.js$/, '')).filter(s => s.startsWith(`${name}-`))
  const mine = all.filter(o => (base(o).startsWith(`${name}.`) || base(o).startsWith(`${name}-`)) && !others.some(s => base(o).startsWith(s)))
  return mine.find(o => !/\.png$/i.test(o.file)) ?? mine[0]
}
/** pictures of the projects made by `moon posters`, by scene name; one older than its scene is out of date */
export function posters() {
  const d = path.join(dirs().state, 'posters'), m = new Map<string, { path: string; mtime: number }>(); if (!fs.existsSync(d)) return m
  for (const f of fs.readdirSync(d)) if (f.endsWith('.jpg')) m.set(f.slice(0, -4), { path: path.join(d, f), mtime: fs.statSync(path.join(d, f)).mtimeMs }); return m
}
/** recoverable: the system's Trash, or .moon/trash */
export function discard(p: string) {
  try { if (process.platform === 'darwin') { execFileSync('/usr/bin/trash', [p], { stdio: 'ignore' }); return 'Trash' } } catch {}
  const t = path.join(dirs().state, 'trash'); fs.mkdirSync(t, { recursive: true }); fs.renameSync(p, path.join(t, `${Date.now()}-${path.basename(p)}`)); return t
}

/** the films that import a scene */
const importing = (name: string) => new RegExp(`(['"])\\./${name}\\.js\\1`, 'g')
export const usedBy = (name: string) => { const d = dirs().scenes; return fs.readdirSync(d).filter(f => f.endsWith('.js') && f !== `${name}.js` && importing(name).test(fs.readFileSync(path.join(d, f), 'utf8'))).map(f => f.slice(0, -3)) }
/** rename a scene; films that import it follow */
export function rename(from: string, to: string) {
  const d = dirs().scenes, films = usedBy(from); fs.renameSync(path.join(d, `${from}.js`), path.join(d, `${to}.js`))
  for (const f of films) { const p = path.join(d, `${f}.js`); fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(importing(from), (_, q) => `${q}./${to}.js${q}`)) } return films
}

// ---- defaults ----
export const SETTINGS: Record<string, string> = { port: 'studio port', quality: 'samples of a render, 1 = as written', fps: 'frame rate of a render', crf: 'video quality, lower = better', mbps: 'bitrate ceiling, 0 = none', cache: 'disk for solved diffusions and video frames, GB (2), 0 = none' }
export function config(): Record<string, string> {
  const { config: p } = dirs(); if (!isFile(p)) return {}
  let c: any; try { c = JSON.parse(fs.readFileSync(p, 'utf8')) } catch (e: any) { throw new MoonError(`${p}: ${e.message}`) }
  return Object.fromEntries(Object.entries(c).filter(([k]) => k in SETTINGS).map(([k, v]) => [k, String(v)]))
}
export function setConfig(key: string, value: string) {
  if (!(key in SETTINGS)) throw new MoonError(`no setting "${key}" — ${Object.keys(SETTINGS).join(', ')}`)
  const p = dirs().config, c = isFile(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : {}
  if (value === 'default') delete c[key]; else { const n = Number(value); if (!(n >= 0) || value.trim() === '') throw new MoonError(`${key}: "${value}" is not a number`); c[key] = n }
  fs.writeFileSync(p, JSON.stringify(c, null, 2) + '\n')
}

// ---- the running studio: one per instance ----
export interface Studio { pid: number; url: string; home: string; clients: number; jobs: any[] }
const lock = () => path.join(dirs().state, 'studio.json')
export const claim = (url: string) => { fs.mkdirSync(dirs().state, { recursive: true }); fs.writeFileSync(lock(), JSON.stringify({ pid: process.pid, url })) }
export const release = () => { try { if (JSON.parse(fs.readFileSync(lock(), 'utf8')).pid === process.pid) fs.rmSync(lock()) } catch {} }
/** asks the server itself: a stale file, or a pid that now belongs to something else, does not count */
export async function studio(): Promise<Studio | null> {
  try { const { url } = JSON.parse(fs.readFileSync(lock(), 'utf8')), s = await (await fetch(`${url}api/status`, { signal: AbortSignal.timeout(2000) })).json(); return s.home === home() ? s : null } catch { return null }
}

// ---- the command ----
const BIN = path.join(ROOT, 'bin/moon.mjs')
const points = (p: string) => { try { return fs.realpathSync(p) === fs.realpathSync(BIN) } catch { return false } }
const onPath = () => (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
export const command = () => onPath().map(d => path.join(d, 'moon')).find(p => fs.existsSync(p) && points(p))
/** put `moon` on the PATH as a link to this program */
export function install(): { link: string; onPath: boolean } {
  const have = command(); if (have) return { link: have, onPath: true }
  if (BIN.split(path.sep).includes('_npx')) throw new MoonError('this copy was fetched by npx and npm may delete it: npm install -g @grandevx/moonview puts the moon command in place')
  const other = onPath().map(d => path.join(d, 'moon')).find(p => fs.existsSync(p)); if (other) throw new MoonError(`another program already answers to "moon": ${other}`)
  const local = path.join(os.homedir(), '.local/bin'), ok = (d: string) => { try { fs.accessSync(d, fs.constants.W_OK); return true } catch { return false } }
  const dir = [local, '/opt/homebrew/bin', '/usr/local/bin'].find(d => onPath().includes(d) && ok(d)) ?? local, link = path.join(dir, 'moon')
  fs.mkdirSync(dir, { recursive: true })
  const old = fs.lstatSync(link, { throwIfNoEntry: false }); if (old) { if (!old.isSymbolicLink()) throw new MoonError(`${link} exists and is not ours`); fs.rmSync(link) } // a link to a program that moved
  fs.chmodSync(BIN, 0o755); fs.symlinkSync(BIN, link); return { link, onPath: onPath().includes(dir) }
}
export function uninstall() { const l = command(); if (!l) throw new MoonError('the moon command is not installed'); if (!fs.lstatSync(l).isSymbolicLink()) throw new MoonError(`${l} is not a link`); fs.rmSync(l); return l }
