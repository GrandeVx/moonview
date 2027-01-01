import { parseArgs } from 'node:util'
import path from 'node:path'
import fs, { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import { ROOT } from './root.ts'
import * as H from './home.ts'
import * as Cache from './cache.ts'
import { MoonError } from '../core/index.ts'

const HELP = `moon — mathematics in, moving light out

  moon                                   open the studio (in a terminal)
  moon ui     [scene] [-p 4848] [-d]     the same, on a scene; -d leaves it running in the background; --no-open
  moon show   [scene] [-t 3] [-f 16:9] [--play|--pause]   drive the open studio from here
  moon status · moon stop                where the data is, what is running · close the studio

scenes
  moon list                              what is in the instance
  moon new    <name> [--template x]      points · field · sound · picture · any scene of the gallery (moon templates)
                     [--picture x.jpg]   starts from a photograph, copied into media/
  moon cp <a> <b> · moon mv <a> <b>      duplicate · rename
  moon rm     <scene or film…>           to the Trash
  moon edit   <scene> · moon cat <scene> · moon path [scene]     your editor · print it · where it is
  moon posters [scene…]                  a picture of every project, and one sheet with them all (--force redoes)
  moon info   <scene> [-t 2]             length, params and their values, layers, cuts, sound

a film from several scenes (transitions: moon docs sequence)
  moon new    <film> --shots a,b,c [--trans light:.8] [--dur 4]
  moon cut    <film>                     its shots: number, time, scene, length, transition
  moon cut    <film> add <scene…> [--at 2] · set <n> · split <seconds> · move <n> <to> · rm <n>
                                         add and set take --dur 4 --from 1.5 --trans iris:.6

look
  moon still  <scene> [-t 2.5]           one frame
  moon sheet  <scene> [-n 12] [--from a --to b]   contact sheet, with exposure stats per frame
  moon strip  <scene> -t 2 [-n 6]        consecutive frames, to judge motion
  moon check  <scene>                    compile, sample frames, report problems
  moon listen <scene|audio file> [-t 2.5] [-o a.wav]   levels, tempo, events, XY figure at t

pictures, videos, 3D scans (moon docs media)
  moon media                             what is in media/, and what is known about it
  moon media  add <file…> · rm <name…>   copy files in · to the Trash
  moon look   <name or file…>            finds faces and eyes, depth, the subject, corners; in a video faces and points that
                                         move. All on this computer. Draws what it found: look at that picture
              --figure               cut out the people, in a video frame by frame · --within x0,y0,x1,y1 where they are
              --eyes x,y,x,y  --mark hand=x,y   by hand, as fractions of the picture · --no-depth --no-cut --spots 60

films
  moon render <scene…> [-f 9:16,16:9] [--from --to] [--ext mp4|mov|gif] [--crf 17] [--mbps 32]
  moon films  [scene]                    what has been rendered
  moon pack   [scene… | title=a,b,c …]   a folder and a zip to look at films and judge them, without MoonView: open index.html
                                         --title name  --size 720 (0 = as rendered)  -o folder  --open in the browser
                                         --one: a single file, the films are inside the page (--size 480) · --no-zip
                                         --texts t.json  to publish: series, codes, titles, captions to copy (moon docs cli)
  moon open   [film, scene or pack] [--reveal] play it · without a name, the folder of the instance

program
  moon docs   [topic]                    the API, by topic
  moon config [key] [value|default]      ${Object.keys(H.SETTINGS).join(' · ')}
  moon cache  [clear]                    solved diffusions kept on disk, so that they open at once
  moon init   <dir>                      another instance; use it with --home <dir> or MOON_HOME
  moon install · moon uninstall · moon doctor

  still sheet strip check render info:
    --set k=0.5 (pin a param, repeatable)  --solo <layer>  --audio track.mp3  --duration 30
    -f 9:16|16:9|1:1|4:5|21:9|WxH   --scale 0.5   --quality 0.25|1|4   --fps 30   -o file
  everywhere: --json   --home <dir>
`
const str = (short?: string) => ({ type: 'string' as const, ...(short ? { short } : {}) }), bool = (short?: string) => ({ type: 'boolean' as const, ...(short ? { short } : {}) })
const parse = () => parseArgs({ allowPositionals: true, allowNegative: true, options: {
  t: str('t'), n: str('n'), out: str('o'), from: str(), to: str(), format: str('f'), scale: str('s'), quality: str('q'), fps: str(), crf: str(), mbps: str(), cols: str(), port: str('p'), ext: str(), template: str(), picture: str(), shots: str(), trans: str(), dur: str(), at: str(), home: str(), solo: str(), audio: str(), duration: str(), set: { type: 'string', multiple: true },
  detach: bool('d'), open: bool(), play: bool(), pause: bool(), reveal: bool(), eyes: str(), mark: { type: 'string', multiple: true }, spots: str(), size: str(), depth: bool(), cut: bool(), figure: bool(), within: str(), title: str(), texts: str(), zip: bool(), one: bool(), force: bool(), json: bool(), help: bool('h'), version: bool(),
} })
let parsed: ReturnType<typeof parse>
try { parsed = parse() } catch (e) { console.error(`${(e as Error).message.split('. ')[0]}\n\n${HELP}`); process.exit(1) }
const { values: v, positionals: [cmd = process.stdout.isTTY && !parsed.values.help && !parsed.values.version ? 'ui' : 'help', file, ...rest] } = parsed
if (v.home) process.env.MOON_HOME = path.resolve(v.home.replace(/^~(?=\/)/, process.env.HOME ?? '~'))
const num = (x: string | undefined, name = 'value') => { if (x === undefined) return; const n = Number(x); if (!Number.isFinite(n) || x.trim() === '') throw new MoonError(`${name}: "${x}" is not a number`); return n }
const N = (k: 't' | 'n' | 'from' | 'to' | 'scale' | 'quality' | 'fps' | 'crf' | 'mbps' | 'cols' | 'port' | 'duration' | 'dur' | 'at' | 'spots' | 'size') => num(v[k], k.length > 1 ? `--${k}` : `-${k}`)
const say = (o: any, human: string) => console.log(v.json ? JSON.stringify(o) : human)
const row = (s: any) => `${String(s.t).padStart(7)}s  mean ${s.mean.toFixed(3)}  p99 ${s.p99.toFixed(2)}  black ${(s.black * 100).toFixed(0).padStart(3)}%  white ${(s.white * 100).toFixed(1).padStart(4)}%`
const table = (rows: string[][]) => { const w = rows[0]?.map((_, i) => Math.max(...rows.map(r => r[i].length))) ?? []; return rows.map(r => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(w[i]))).join('  ')).join('\n') }
const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`, need = (x: string | undefined, what: string) => { if (!x) throw new MoonError(`moon ${cmd}: ${what}`); return x }
const about = (p: string) => readFileSync(p, 'utf8').match(/^\/\/ ?(.*)/)?.[1] ?? ''
const launch = (c: string, a: string[]) => spawn(c, a, { stdio: 'ignore', detached: true }).on('error', e => console.error(e.message)).unref()
const system = (target: string, reveal = false) => (process.platform === 'darwin' ? launch('open', reveal ? ['-R', target] : [target]) : process.platform === 'win32' ? launch('explorer', [reveal ? `/select,${target}` : target]) : launch('xdg-open', [reveal ? path.dirname(target) : target]))
const own = (name: string) => { const p = path.join(H.dirs().scenes, `${H.validName(name)}.js`); if (!existsSync(p)) throw new MoonError(`no scene "${name}" in ${H.dirs().scenes}`); return p }
const free = (name: string) => { const p = path.join(H.dirs().scenes, `${H.validName(name)}.js`); if (existsSync(p)) throw new MoonError(`${p} already exists`); return p }
const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms))
const post = async (s: H.Studio, what: string, body: any) => { const r = await fetch(`${s.url}api/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j: any = await r.json(); if (!r.ok) throw new MoonError(j.error); return j }

/** commands that need no picture: files, studio, settings */
const simple: Record<string, () => Promise<any> | any> = {
  help: () => console.log(HELP),
  docs() {
    const dir = path.join(ROOT, 'docs/api'), all = readdirSync(dir).map(f => f.replace('.md', ''))
    if (file && !all.includes(file)) throw new MoonError(`no such topic "${file}" — ${all.join(', ')}`)
    console.log(file ? readFileSync(path.join(dir, `${file}.md`), 'utf8') : all.map(t => `${t.padEnd(10)} ${readFileSync(path.join(dir, `${t}.md`), 'utf8').split('\n').find(l => l && !l.startsWith('#'))}`).join('\n'))
  },
  init() { const dir = path.resolve(need(file, 'where?')), fresh = H.init(dir); say({ home: dir, created: fresh }, fresh ? `${dir}\nuse it with: moon --home ${dir}   or   export MOON_HOME=${dir}` : `${dir} is already an instance`) },
  install() { const r = H.install(); const d = H.ensure(); say({ ...r, home: d.home }, `command  ${r.link}\ndata     ${d.home}${r.onPath ? '\n\nmoon' : `\n\nadd this line to ~/.zshrc, then open a new terminal:\n  export PATH="${path.dirname(r.link)}:$PATH"`}`) },
  uninstall() { const l = H.uninstall(); say({ removed: l }, `removed ${l}\nyour films are still in ${H.home()}`) },
  async doctor() {
    const rows: [string, boolean, string][] = [], test = async (name: string, f: () => any) => { try { rows.push([name, true, String(await f())]) } catch (e: any) { rows.push([name, false, e.message.split('\n')[0]]) } }
    await test('command', () => { const c = H.command(); if (!c) throw new MoonError(`not installed: ${ROOT.includes('_npx') ? 'npm install -g @grandevx/moonview' : `${path.join(ROOT, 'bin/moon.mjs')} install`}`); return c })
    await test('data', () => { const h = H.ensure(); fs.accessSync(h.home, fs.constants.W_OK); return h.home })
    await test('settings', () => JSON.stringify(H.config()))
    await test('node', () => process.version)
    await test('gpu', async () => { const { nodeHost } = await import('./host.ts'), d = (await nodeHost()).device, i = (d as any).adapterInfo; return [i?.vendor, i?.architecture, i?.description].filter(Boolean).join(' ') || 'ok' })
    await test('ffmpeg', async () => { const m = await import('./host.ts'); return (await m.run(m.FFMPEG, ['-version'])).toString().split('\n')[0].slice(0, 60) })
    if (rows.some(r => !r[1])) process.exitCode = 1
    say(rows.map(([name, ok, detail]) => ({ name, ok, detail })), table(rows.map(([a, ok, b]) => [ok ? ' ' : '!', a, b])))
  },
  config() {
    H.ensure(); if (rest[0] !== undefined) H.setConfig(file!, rest[0]); else if (file && !(file in H.SETTINGS)) throw new MoonError(`no setting "${file}" — ${Object.keys(H.SETTINGS).join(', ')}`)
    const c = H.config(); say(c, table(Object.entries(H.SETTINGS).filter(([k]) => !file || k === file).map(([k, d]) => [k, c[k] ?? '-', d])))
  },
  cache() {
    H.ensure(); if (file && file !== 'clear') throw new MoonError('moon cache shows it, moon cache clear empties it')
    const u = file ? Cache.clear() : Cache.usage(); say({ ...u, ...(file ? { cleared: true } : {}) }, file ? `freed ${mb(u.bytes)}` : `${u.files} files   ${mb(u.bytes)} of ${mb(u.limit)}\n${u.path}`)
  },
  async ui() {
    H.ensure(); const scene = file && path.basename(own(file), '.js'), at = scene ? `#${encodeURIComponent(scene)}` : '', browse = v.open ?? (!!process.stdout.isTTY && !v.json)
    const greet = (url: string, more = '') => say({ url: url + at, home: H.home() }, `moonview  ${url}${at}\n          ${H.home()}${more}`), running = await H.studio()
    if (running) { // one studio per instance: use the one that is open
      if (running.clients) { if (scene) await post(running, 'show', { scene }) } else if (browse) system(running.url + at)
      return greet(running.url, '\n          already running')
    }
    const port = N('port') ?? num(H.config().port, 'port')
    if (v.detach) {
      const { state } = H.dirs(), log = path.join(state, 'studio.log'); fs.mkdirSync(state, { recursive: true }); const fd = fs.openSync(log, 'w')
      const c = spawn(process.execPath, [path.join(ROOT, 'bin/moon.mjs'), 'ui', '--no-open', ...(port ? ['-p', String(port)] : [])], { detached: true, stdio: ['ignore', fd, fd] }); c.unref()
      for (let i = 0; i < 150; i++) { await wait(200); const s = await H.studio(); if (s) { if (browse) system(s.url + at); return greet(s.url, '\n          in the background; moon stop closes it') } if (c.exitCode !== null) break }
      throw new MoonError(`the studio did not start:\n${readFileSync(log, 'utf8').trim()}`)
    }
    const { serve } = await import('./server.ts'), s = await serve({ port, scene }); greet(s.url, process.stdout.isTTY ? '\n          ctrl-c closes it' : ''); if (browse) system(s.url + at)
    return new Promise<void>(() => {})
  },
  async show() {
    H.ensure(); const s = await H.studio(); if (!s) throw new MoonError('the studio is not running: moon ui -d'); if (!s.clients) throw new MoonError(`the studio is running but no window is open: ${s.url}`)
    const what = { scene: file && path.basename(own(file), '.js'), t: N('t'), format: v.format, play: v.play ? true : v.pause ? false : undefined }; if (v.format) (await import('./render.ts')).sizeOf(v.format)
    await post(s, 'show', what); say({ ok: true, ...what }, 'ok')
  },
  async status() {
    const d = H.ensure(), s = await H.studio(), scenes = names(), films = H.outputs(), jobs = (s?.jobs ?? []).filter(j => j.state === 'running' || j.state === 'queued')
    say({ home: d.home, program: ROOT, command: H.command() ?? null, scenes: scenes.length, outputs: films.length, bytes: films.reduce((a, f) => a + f.size, 0), studio: s && { url: s.url, pid: s.pid, windows: s.clients }, jobs, config: H.config() },
      table([['data', d.home], ['program', ROOT], ['command', H.command() ?? 'not installed (moon install)'], ['scenes', String(scenes.length)], ['films', `${films.length}   ${mb(films.reduce((a, f) => a + f.size, 0))}`], ['studio', s ? `${s.url}   ${s.clients ? 'open' : 'no window'}` : 'closed'], ...jobs.map(j => ['render', `${j.file}   ${j.state === 'queued' ? 'queued' : `${j.done}/${j.total}`}`])]))
  },
  async stop() {
    H.ensure(); const s = await H.studio(); if (!s) return say({ stopped: false }, 'the studio is not running')
    const busy = s.jobs.filter(j => j.state === 'running' || j.state === 'queued').length; if (busy && !v.force) throw new MoonError(`the studio is rendering (${busy} left); --force stops it anyway`)
    process.kill(s.pid, 'SIGTERM'); for (let i = 0; i < 50 && (await H.studio()); i++) await wait(100); say({ stopped: true }, 'stopped')
  },
  list() { const d = H.ensure(), l = names().map(name => ({ name, about: about(path.join(d.scenes, `${name}.js`)), path: path.join(d.scenes, `${name}.js`) })); say(l, l.length ? table(l.map(s => [s.name, s.about])) : 'no scenes yet: moon new <name>') },
  async templates() { const { TEMPLATES } = await import('../ui/templates.ts'), l = [...Object.entries(TEMPLATES).map(([name, t]) => ({ name, about: t.note })), ...H.gallery().map(name => ({ name, about: about(path.join(ROOT, 'scenes', `${name}.js`)) }))]; say(l, table(l.map(s => [s.name, s.about]))) },
  async new() {
    H.ensure(); const p = free(need(file, 'which name?')), k = v.picture ? 'picture' : v.template
    if (v.shots) { const M = await import('./montage.ts'); return save(p, M.film(v.shots.split(',').map(s => path.basename(s.trim(), '.js')), { dur: N('dur'), from: N('from'), trans: v.trans ? M.transition(v.trans) : undefined }, n => names().includes(n))) }
    const { TEMPLATES } = await import('../ui/templates.ts')
    if (k && !TEMPLATES[k] && !H.gallery().includes(k)) throw new MoonError(`no template "${k}" — ${[...Object.keys(TEMPLATES), ...H.gallery()].join(', ')}`)
    let pic = ''; if (k === 'picture') { const M = await import('./media.ts'), f = v.picture ?? M.listMedia().find(m => m.kind !== 'scan' && !m.gallery)?.file; if (!f) throw new MoonError('no picture in media/ yet: moon new <name> --picture photo.jpg'); const at = await M.findMedia(f, process.cwd()); pic = [H.dirs().media, path.join(ROOT, 'media')].includes(path.dirname(at)) ? path.basename(at) : path.basename(M.addMedia(at)) }
    writeFileSync(p, !k ? readFileSync(path.join(ROOT, 'docs/template.js'), 'utf8') : TEMPLATES[k]?.source.replaceAll('PICTURE', pic) ?? readFileSync(path.join(ROOT, 'scenes', `${k}.js`), 'utf8')); say({ out: p }, p)
  },
  cp() { H.ensure(); const a = own(need(file, 'which scene?')), b = free(need(rest[0], 'to which name?')); fs.copyFileSync(a, b); say({ out: b }, b) },
  mv() { H.ensure(); const a = own(need(file, 'which scene?')), b = free(need(rest[0], 'to which name?')), films = H.rename(path.basename(a, '.js'), path.basename(b, '.js')); say({ out: b, films }, `${b}${films.length ? `\nupdated in ${films.join(', ')}` : ''}`) },
  rm() {
    const d = H.ensure(); need(file, 'what?')
    const all = [file!, ...rest].map(n => { if (!H.MEDIA.test(n)) return own(n); const o = H.outputs().find(o => o.file === n); if (!o) throw new MoonError(`no film "${n}" in ${d.out}`); return o.path }) // all must exist before any goes
    for (const p of all) { const films = p.endsWith('.js') ? H.usedBy(path.basename(p, '.js')) : []; say({ removed: p, to: H.discard(p), films }, `${path.basename(p)} → trash${films.length ? `   still a shot of ${films.join(', ')}` : ''}`) }
  },
  async cut() {
    H.ensure(); const p = own(need(file, 'which film?')), M = await import('./montage.ts'), [verb, ...a] = rest, src = readFileSync(p, 'utf8')
    if (!verb) { M.read(src); return shotsOf(p) }
    const nth = (x: string | undefined, what = 'which shot?') => { const n = num(need(x, what), 'shot')!; return n - 1 }, opts = () => ({ dur: N('dur'), from: N('from'), trans: v.trans ? M.transition(v.trans) : undefined })
    let op: import('./montage.ts').Op
    if (verb === 'add') { need(a[0], 'add which scene?'); op = { op: 'add', scenes: a.map(s => path.basename(s, '.js')), at: v.at === undefined ? undefined : N('at')! - 1, ...opts() } }
    else if (verb === 'set') { if (v.dur === undefined && v.from === undefined && !v.trans) throw new MoonError('set what? --dur 4, --from 1.5, --trans iris:.6'); op = { op: 'set', i: nth(a[0]), ...opts() } }
    else if (verb === 'move') op = { op: 'move', i: nth(a[0]), to: nth(a[1], 'to which place?') }
    else if (verb === 'rm') op = { op: 'remove', i: nth(a[0]) }
    else if (verb === 'split') {
      const t = num(need(a[0], 'at which second of the film?'), 'split')!, { timeline } = await import('../core/index.ts'), def = (await (await import('./host.ts')).loadScene(p)).def, tl = timeline(def.shots), i = tl.findLastIndex(s => t >= s.start)
      if (i < 0 || t > tl[i].end) throw new MoonError(`${t}s is outside the film (${def.duration}s)`); op = { op: 'split', i, t: t - tl[i].start, now: { dur: tl[i].end - tl[i].start, from: tl[i].from } }
    } else throw new MoonError(`moon cut: "${verb}"? add, set, split, move, rm`)
    return save(p, M.edit(src, op, n => n !== path.basename(p, '.js') && names().includes(n)))
  },
  async media() {
    const d = H.ensure(), M = await import('./media.ts')
    if (file === 'add') { need(rest[0], 'add which file?'); for (const f of rest) { const p = M.addMedia(f); say({ out: p, use: path.basename(p) }, `${p}\n  const x = await media('${path.basename(p)}')`) } return }
    if (file === 'rm') { need(rest[0], 'remove which?'); for (const f of rest) say({ removed: f, to: M.removeMedia(f) }, `${f} → trash`); return }
    if (file) throw new MoonError('moon media · moon media add <file…> · moon media rm <name…>')
    const l = M.listMedia(); say(l, l.length ? table(l.map(m => [m.file, m.kind, mb(m.size).padStart(9), m.kind === 'scan' ? '' : m.faces === undefined ? 'not looked at' : `${m.faces} face${m.faces === 1 ? '' : 's'}${m.depth ? '  depth' : ''}${m.cut ? '  cut' : ''}`, m.gallery ? `comes with MoonView${m.away ? ', downloaded when used' : ''}` : ''])) : `nothing in ${d.media}: moon media add <file>`)
  },
  async look() {
    H.ensure(); need(file, 'at which picture or video?'); await import('./host.ts'); const M = await import('./media.ts'), { look } = await import('./look.ts')
    const pair = (t: string) => { const [k, at] = t.split('='), q = (at ?? '').split(',').map(Number); if (!/^[a-z]\w*$/i.test(k) || q.length !== 2 || !q.every(x => x >= 0 && x <= 1)) throw new MoonError(`--mark ${t}: write name=x,y with fractions of the picture, 0..1`); return [k, q] }
    const o = { eyes: v.eyes?.split(',').map(Number), mark: v.mark && Object.fromEntries(v.mark.map(pair)), noDepth: v.depth === false, noCut: v.cut === false, spots: N('spots'), fps: N('fps'), from: N('from'), dur: N('dur'), size: N('size'), figure: v.figure, within: v.within?.split(',').map(Number) }, f = (p: number[]) => p.map(x => x.toFixed(3)).join(' ')
    for (const x of [file!, ...rest]) {
      const r = await look(await M.findMedia(x, process.cwd()), o), m = r.marks, F = m.frames ? m.frames[0] : m.faces ?? []
      say(r.kind === 'video' ? { ...r, marks: { faces: F, figure: m.figure && { ...m.figure, at: m.figure.at.length }, framesWithFaces: m.frames?.filter(l => l.length).length, tracks: m.tracks?.length } } : r, [`${path.basename(r.file)}   ${r.width}×${r.height}${r.frames ? `   ${r.frames} frames` : ''}`,
        ...(F.length ? F.map((q, i) => `  face ${i}   eyeL ${f(q.eyeL)}   eyeR ${f(q.eyeR)}   nose ${f(q.nose)}   mouth ${f(q.mouth)}${q.score ? `   ${q.score.toFixed(2)}` : ''}`) : ['  no face found; if there is one:  --eyes x,y,x,y']), ...(m.frames ? [`  faces in ${m.frames.filter(l => l.length).length} frames · ${m.tracks?.length ?? 0} moving points`] : [`  ${m.spots?.length ?? 0} spots${r.depth ? ' · depth' : ''}${r.cut ? ' · cut-out' : ''}`]), ...(m.figure ? [`  figure   box ${f(m.figure.at[0].slice(0, 4))}   centre ${f(m.figure.at[0].slice(4, 6))}   deep ${f(m.figure.at[0].slice(7, 9))}   ${(m.figure.at[0][6] * 100).toFixed(1)}% of the picture${m.figure.at.length > 1 ? `   ${m.figure.at.length} frames` : ''}`] : []), ...Object.entries(m.points ?? {}).map(([k, p]) => `  ${k}   ${f(p)}`), `  ${r.preview}`].join('\n'))
    }
  },
  cat() { H.ensure(); process.stdout.write(readFileSync(H.sceneFile(need(file, 'which scene?')), 'utf8')) },
  path() { const d = H.ensure(), p = file ? H.sceneFile(file) : d.home; say({ path: p }, p) },
  edit() { H.ensure(); const p = H.sceneFile(need(file, 'which scene?')), e = process.env.VISUAL || process.env.EDITOR; if (e && process.stdin.isTTY) { const r = spawnSync(`${e} "$MOON_FILE"`, { stdio: 'inherit', shell: true, env: { ...process.env, MOON_FILE: p } }); process.exitCode = r.status ?? 1 } else if (process.platform === 'darwin') launch('open', ['-t', p]); else system(p); if (!e || v.json) say({ path: p }, p) },
  films() { H.ensure(); const l = H.outputs().filter(o => !file || o.file.startsWith(file) || path.basename(o.file).startsWith(file)); say(l, l.length ? table(l.map(o => [o.file, mb(o.size).padStart(9), new Date(o.mtime).toLocaleString('sv').slice(0, 16)])) : 'nothing rendered yet: moon render <scene>') },
  async pack() {
    const d = H.ensure(), P = await import('./pack.ts'), said = [file, ...rest].filter(Boolean) as string[], all = names(), films: import('./pack.ts').Film[] = [], none: string[] = []
    const add = (name: string, chapter?: string, asked = true) => { const o = H.outputOf(`${name}.mp4`) ?? H.outputOf(name), src = path.join(d.scenes, `${name}.js`); if (!o || /\.png$/i.test(o.file)) { if (asked) none.push(name); return } if (!films.some(f => f.name === name)) films.push({ name, file: o.path, chapter, about: existsSync(src) ? about(src) : '' }) }
    const T = v.texts ? JSON.parse(readFileSync(path.resolve(v.texts), 'utf8')) as { series?: Record<string, string>; films: { scene: string; as?: string; code?: string; title?: string; series?: string; post?: number; at?: number; text?: Record<string, string> }[] } : undefined
    if (T) for (const t of T.films) { if (said.length && !said.includes(t.scene)) continue; const n = films.length; add(t.scene, t.series && (T.series?.[t.series] ? `${t.series}   ${T.series[t.series]}` : t.series)); if (films.length > n) Object.assign(films[n], { name: t.as ?? t.scene, code: t.code, title: t.title, text: t.text, post: t.post, at: t.at }) }
    else for (const s of said) { const [, title, list] = s.match(/^([^=]+)=(.+)$/) ?? []; if (list) list.split(',').filter(Boolean).forEach(n => add(n.trim(), title)); else add(s) }
    if (!said.length && !T) all.forEach(n => add(n, undefined, false))
    if (none.length) throw new MoonError(`not rendered yet: ${none.join(' ')}\nmoon render ${none.join(' ')}`); if (!films.length) throw new MoonError('nothing rendered yet: moon render <scene>')
    const title = v.title ?? 'films', size = N('size') ?? (v.one ? 480 : 720), slug = `pack-${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'films'}`, one = v.one ? path.resolve(v.out ?? path.join(d.out, `${slug}.html`)) : undefined, out = one ? path.join(d.state, 'packs', `${slug}-${size}`) : path.resolve(v.out ?? path.join(d.out, slug))
    const r = await P.pack(films, out, { title, size, one, zip: v.zip, onFilm: f => { if (!v.json) console.log(`${f.name.padEnd(18)} ${f.dur.toFixed(1)}s`) } })
    if (v.open) system(r.page)
    say({ out: r.out, page: r.page, zip: r.zip, films: r.films.map(f => f.name) }, r.zip ? `${r.page}\n${r.zip}  ${mb(r.bytes)}` : `${r.page}  ${mb(r.bytes)}`)
  },
  open() { const d = H.ensure(); if (!file) { system(d.home); return say({ path: d.home }, d.home) } const pk = [path.join(d.out, path.basename(file), 'index.html'), path.join(d.out, `${path.basename(file, '.html')}.html`)].find(p => existsSync(p)); if (pk) { system(pk, v.reveal); return say({ path: pk }, pk) } const o = H.outputOf(file); if (!o) throw new MoonError(`nothing rendered for "${file}": moon render ${file}`); system(o.path, v.reveal); say({ path: o.path }, o.path) },
}
const names = () => readdirSync(H.dirs().scenes).filter(f => /^[^_.].*\.js$/.test(f)).map(f => f.slice(0, -3)).sort()
/** the shots of a film, as they play */
async function shotsOf(p: string) {
  const { loadScene } = await import('./host.ts'), { timeline } = await import('../core/index.ts'), M = await import('./montage.ts'), { def, source } = await loadScene(p), text = M.read(source).shots
  const shots = timeline(def.shots).map((s, i) => ({ n: i + 1, start: s.start, dur: s.end - s.start, from: s.from, scene: text[i]?.label, of: def.shots[i].scene.duration, trans: s.over ? { kind: def.shots[i].trans.kind, dur: s.over } : null })), f = (x: number) => String(+x.toFixed(2))
  say({ path: p, duration: def.duration, shots }, `${table(shots.map(s => [String(s.n).padStart(3), `${f(s.start)}s`, s.scene ?? '', `${f(s.dur)}s`, `from ${f(s.from)} of ${f(s.of)}`, s.trans ? `${s.trans.kind.length > 12 ? 'custom' : s.trans.kind} ${f(s.trans.dur)}` : 'cut']))}\n${f(def.duration)}s   ${p}`)
}
/** write a film, but never leave one that no longer loads */
async function save(p: string, text: string) {
  const before = existsSync(p) ? readFileSync(p, 'utf8') : null; writeFileSync(p, text)
  try { await shotsOf(p) } catch (e) { if (before === null) fs.rmSync(p); else writeFileSync(p, before); throw e }
}
const picture = ['still', 'sheet', 'strip', 'render', 'check', 'info', 'listen', 'posters']

/** a look at every project: refresh the pictures that are older than their scene, then lay them on one sheet */
async function postersCmd() {
  const d = H.dirs(), R = await import('./render.ts'), all = names(), want = file ? [file, ...rest].map(n => path.basename(own(n), '.js')) : all, folder = path.join(d.state, 'posters'), have = H.posters(); fs.mkdirSync(folder, { recursive: true })
  for (const n of have.keys()) if (!all.includes(n)) fs.rmSync(path.join(folder, `${n}.jpg`))
  for (const name of want) { // a picture carries the date of the scene it shows: a save during the render still makes it old
    const src = path.join(d.scenes, `${name}.js`), out = path.join(folder, `${name}.jpg`), stamp = fs.statSync(src).mtimeMs
    if (!v.force && (have.get(name)?.mtime ?? 0) >= stamp) continue
    try { const t = await R.poster(src, out); fs.utimesSync(out, (stamp + 5) / 1000, (stamp + 5) / 1000); say({ name, t, out }, `${name.padEnd(18)} ${t.toFixed(2)}s`) } catch (e: any) { fs.rmSync(out, { force: true }); say({ name, error: e.message }, `${name.padEnd(18)} ! ${e.message.trim().split('\n')[0]}`) }
  }
  const now = H.posters(), sheet = path.join(d.state, 'projects.jpg'); await R.board(all.map(name => ({ name, path: now.get(name)?.path })), sheet); say({ sheet }, sheet)
}

async function main() {
  if (v.version) return console.log(JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version)
  if (v.help) return console.log(HELP)
  if (Object.hasOwn(simple, cmd)) return simple[cmd]()
  if (!picture.includes(cmd)) throw new MoonError(`unknown command "${cmd}"   (moon help lists them)`)
  const dir = H.ensure(); if (cmd === 'posters') return postersCmd()
  need(file, cmd === 'listen' ? 'which scene or audio file?' : 'which scene?')
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(130)) // through 'exit', which removes the unfinished film
  if (cmd === 'listen') {
    const X = await import('./host.ts'), R = await import('./render.ts'), A = await import('../core/audio/index.ts'), isAudio = /\.(wav|mp3|m4a|aac|flac|ogg|mp4|mov)$/i.test(file)
    let track: any
    if (isAudio) { const d = await X.decodeAudio(H.soundFile(file, process.cwd())); track = await A.buildAudio({ file }, d.L.length / d.sr, { decodeAudio: async () => d }) }
    else { const def = R.tweak((await X.loadScene(file)).def, { audio: v.audio, duration: N('duration') }); track = def.isSequence ? (await R.open(file, { scale: 0.1, audio: v.audio })).audio : await A.buildAudio(def.audio, def.duration, { decodeAudio: X.decodeAudio }) }
    if (track.silent) return say({ silent: true }, 'silent')
    if (v.out) writeFileSync(v.out, R.wav(track.L, track.R, track.sr))
    const d: any = A.describe(track), t = N('t')
    return say(d.json ?? d, d.text + (t === undefined ? '' : `\n\nXY figure at ${t}s  ${JSON.stringify(A.figure(track, t).ratios)}\n${A.scope(track, t)}`))
  }
  const R = await import('./render.ts'), c = cmd === 'render' ? H.config() : {}
  const base = { scale: N('scale'), quality: N('quality') ?? num(c.quality), fps: N('fps') ?? num(c.fps), set: v.set, solo: v.solo, audio: v.audio, duration: N('duration') }, opt = { ...base, format: v.format }
  const given = Object.fromEntries(Object.entries(opt).filter(x => x[1] !== undefined))
  /** out/<scene>.ext, and out/<scene>-16x9.ext when it is not the scene's own format */
  const outOf = (r: any, ext: string, name = file, format = v.format) => v.out ?? path.join(dir.out, `${path.basename(name).replace(/\.\w+$/, '')}${format && String(R.sizeOf(format)) !== String(R.sizeOf(r.def.format ?? '9:16')) ? `-${format.replace(':', 'x')}` : ''}${ext}`)
  if (cmd !== 'render' && rest.length) throw new MoonError(`moon ${cmd} takes one scene`)
  if (cmd === 'still') {
    const r = await R.open(file, opt), t = N('t') ?? r.duration / 2, t0 = performance.now(), px = await R.steady(r, async r => { await r.still(t); return new R.Reader(r).grab() }), ms = Math.round(performance.now() - t0), out = outOf(r, '.png')
    R.savePng(px, r.W, r.H, out); const s = { t, ...R.stats(px, r.W, r.H), ms, out: path.resolve(out) }; say(s, `${row(s)}  ${ms}ms\n${s.out}`)
  } else if (cmd === 'sheet' || cmd === 'strip') {
    const r = await R.open(file, { scale: 0.5, ...given }), n = N('n') ?? (cmd === 'strip' ? 6 : 12), a = N('from') ?? 0, b = N('to') ?? r.duration
    const times = cmd === 'strip' ? Array.from({ length: n }, (_, i) => (N('t') ?? 0) + i / r.fps) : Array.from({ length: n }, (_, i) => a + (b - a) * (i + 0.5) / n)
    const out = outOf(r, `.${cmd}.png`), info = await R.steady(r, r => R.sheet(r, times, out, N('cols') ?? Math.min(n, cmd === 'strip' ? 6 : 4), r.W > r.H ? 640 : 420)); say({ out: path.resolve(out), frames: info }, `${info.map(row).join('\n')}\n${path.resolve(out)}`)
  } else if (cmd === 'render') {
    const scenes = [file, ...rest], formats = v.format?.split(',') ?? [undefined], ext = v.ext ?? 'mp4'
    if (!['mp4', 'mov', 'gif'].includes(ext)) throw new MoonError(`--ext ${ext}: mp4, mov or gif`)
    if (v.out && scenes.length * formats.length > 1) throw new MoonError('-o names one film: leave it out to render several')
    scenes.forEach(H.sceneFile); formats.forEach(f => f && R.sizeOf(f)) // mistakes now, not after the first film
    for (const scene of scenes) for (const format of formats) {
      const r = await R.open(scene, { ...base, format }); let last = 0
      const res = await R.renderVideo(r, { out: outOf(r, `.${ext}`, scene, format), from: N('from'), to: N('to'), crf: N('crf') ?? num(c.crf), mbps: N('mbps') ?? num(c.mbps), onProgress: (d, n, fps) => { const now = Date.now(); if (process.env.MOON_PROGRESS) { if (now - last > 100 || d === n) { last = now; process.stderr.write(JSON.stringify({ progress: { done: d, total: n, fps, eta: (n - d) / fps } }) + '\n') } } else if (!v.json && process.stderr.isTTY && now - last > 200) { last = now; process.stderr.write(`\r  ${d}/${n}  ${fps.toFixed(1)} fps  ${Math.round((n - d) / fps)}s left   `) } } })
      if (process.stderr.isTTY) process.stderr.write('\r\x1b[K'); say(res, `${res.out}\n${res.size}  ${res.frames} frames  ${res.seconds.toFixed(2)}s  in ${(res.ms / 1000).toFixed(1)}s`); r.dispose()
    }
  } else if (cmd === 'info') {
    const r = await R.open(file, { ...given, scale: 0.1, quality: 0.01 }), t = N('t') ?? 0, d = r.def, f = await R.steady(r, r => r.still(t)), ev: Record<string, number> = {}; for (const e of r.audio.events) ev[e.name] = (ev[e.name] ?? 0) + 1
    const P = Object.fromEntries(Object.keys(d.params ?? {}).map(k => { const x = (f.P as any)[k]; return [k, typeof x === 'number' ? x : Array.from(x)] })), show = (x: any) => (Array.isArray(x) ? x : [x]).map(n => Number(n).toFixed(3)).join(', ')
    const o = { path: H.sceneFile(file), title: d.title, duration: r.duration, fps: r.fps, format: d.format ?? '9:16', t, params: P, layers: d.isSequence ? [] : d.layers.filter(Boolean).map((l: any, i: number) => ({ n: i + 1, name: l.name, kind: l.kind })), shots: d.isSequence ? d.shots.map((s: any) => ({ title: s.scene.title, dur: s.dur, trans: s.trans?.kind })) : undefined, cuts: [...new Set(f.cuts)], sound: r.audio.silent ? null : { events: ev } }
    say(o, table([['path', o.path], ...(o.title ? [['title', o.title]] : []), ['length', `${o.duration} s   ${o.fps} fps   ${o.format}`], ...(o.cuts.length ? [['cuts', o.cuts.join(' ')]] : []), ['sound', o.sound ? Object.entries(ev).map(([k, n]) => `${k} ${n}`).join('  ') || 'yes' : 'silent'], ...o.layers.map((l: any) => ['layer', `${l.n}  ${l.name ? `${l.name}  (${l.kind})` : l.kind}`]), ...(o.shots ?? []).map((s: any, i: number) => ['shot', `${i + 1}  ${s.title ?? ''}  ${s.dur ?? ''}s  ${s.trans ?? ''}`]), ...Object.entries(P).map(([k, x]) => ['param', `${k} = ${show(x)}   at ${t}s`])]))
  } else if (cmd === 'check') {
    const r = await R.open(file, { scale: 0.25, quality: 0.1, ...given }), warn: string[] = [], frames: any[] = []
    await R.steady(r, async r => { const rd = new R.Reader(r); warn.length = frames.length = 0
    for (let i = 0; i < 9; i++) { const t = Math.min(r.duration - 1 / r.fps, r.duration * i / 8); await r.still(t); const s = { t: Math.round(t * 100) / 100, ...R.stats(await rd.grab(), r.W, r.H) }; frames.push(s); if (s.black > 0.997) warn.push(`${s.t}s: frame is black`); if (s.white > 0.97) warn.push(`${s.t}s: frame is blank white`); else if (s.white > 0.35 && s.black > 0.05) warn.push(`${s.t}s: ${Math.round(s.white * 100)}% clipped to white`) } })
    say({ ok: true, warnings: warn, frames }, `${frames.map(row).join('\n')}\n${warn.length ? warn.map(w => `! ${w}`).join('\n') : 'ok'}`)
  }
}
try { await main(); process.exit(process.exitCode ?? 0) } catch (e: any) {
  if (v.json) console.log(JSON.stringify({ ok: false, error: e.message }))
  else console.error(e instanceof MoonError || !e.stack ? `\n${e.message}\n` : `\n${e.stack.split('\n').filter((l: string, i: number) => i === 0 || !l.includes('node:internal')).slice(0, 6).join('\n')}\n`)
  process.exit(1)
}
