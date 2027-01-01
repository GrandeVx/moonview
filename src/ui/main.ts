// The studio. State lives in the Player (picture) and on disk (scenes); this file only connects them to lines and keys.
import { h, fill, stored, drag, clock, span, bytes } from './dom.ts'
import { api, listen, type Op, type SceneInfo, type Output, type Job, type MediaInfo } from './api.ts'
import { browserHost, loadFonts, Screen } from './host.ts'
import { Player, type Fault } from './player.ts'
import { Editor } from './editor.ts'
import { Timeline } from './timeline.ts'
import { palette, ask, RenderSheet, Viewer, overlayOpen, closeOverlay, jobLine, progressText, type Command } from './overlay.ts'
import { TEMPLATES } from './templates.ts'
import { Projects } from './projects.ts'
import { Montage } from './montage.ts'

const app = document.getElementById('app')!
const plain = (title: string, text: string) => fill(app, h('div.plain', null, h('p', null, title), h('p.dim', null, text)))
const FORMATS = ['9:16', '16:9', '1:1', '4:5'], QUALITY: [string, 'auto' | number][] = [['auto', 'auto'], ['0.25', 0.25], ['0.5', 0.5], ['1', 1]]

async function boot() {
  if (!navigator.gpu) return plain('This browser has no WebGPU.', 'The studio draws with the graphics processor. Open this page in a current Chrome, Edge or Safari. Scenes still render from the terminal: moon render <scene>')
  await loadFonts()
  let player: Player, lost = 0
  const canvas = h('canvas.picture')
  let host
  try { host = await browserHost(m => gpuFault(m), m => { if (Date.now() - lost > 8000) { lost = Date.now(); location.reload() } else plain('The graphics processor stopped.', m) }) }
  catch { return plain('WebGPU found no graphics adapter.', 'Hardware acceleration may be off in the browser settings.') }

  // ---- state ----
  let scenes: SceneInfo[] = [], outputs: Output[] = [], jobs: Job[] = [], media: MediaInfo[] = [], looking: string[] = [], name = '', saved = '', disk: string | null = null, dirty = false, fault: Fault | null = null, faultAt: number | null = null, compiling = 0, linked = true
  const split = stored('split', 0.46), drawerOn = stored('drawer', false), paramsOn = stored('params', true), kind = stored<'films' | 'stills' | 'media'>('files', 'films'), loopOn = stored('loop', true), muted = stored('mute', false)
  let view: 'split' | 'picture' | 'editor' = 'split'

  // ---- lines ----
  const btn = (label: any, run: () => void, title = '') => h('button', { onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); run() }, title }, label)
  const allEl = btn('projects', () => showProjects(!projects.on), 'all the projects  g'), listEl = btn('files', () => toggleDrawer(), 'projects and films, beside the code  d'), nameEl = btn('', () => showProjects(false)), noteEl = h('span.dimmer')
  const formatEls = FORMATS.map(f => btn(f, () => void player.setFormat(f).then(chrome))), qualityEls = QUALITY.map(([l, q]) => btn(l, () => { void player.setQuality(q).then(chrome); chrome() }, q === 'auto' ? 'follow the machine while playing, full quality when paused' : `fixed: ${l} size, ${l} samples`))
  const renderEl = btn('render', () => sheet.open(), 'r'), hair = h('i')
  const top = h('header', null, h('span.brand', null, 'moonview'), allEl, nameEl, listEl, noteEl, h('span.gap'), h('span.group', null, formatEls), h('span.group', null, qualityEls), renderEl)
  const drawer = h('nav'), editEl = h('div.code'), faultEl = h('div.fault', { hidden: true }), diskEl = h('div.disk', { hidden: true })
  const left = h('section.left', null, editEl, diskEl, faultEl), rule = h('div.rule'), veilEl = h('div.opening', { hidden: true }), stage = h('div.stage', null, canvas, veilEl)
  const viewer = new Viewer(() => fit()), pane = h('section.pane', null, stage, viewer.el)
  const playEl = btn('play', () => void player.toggle(), 'space'), loopEl = btn('loop', () => setLoop(!player.loop), 'l'), muteEl = btn('sound', () => setMute(!muted.get()), 'm'), timeEl = h('span.time'), frameEl = h('span.dim'), rangeEl = btn('', () => { player.setRange(null); line.statics() }, 'clear range  x'), statEl = h('span.dim')
  const bar = h('div.transport', null, playEl, timeEl, frameEl, loopEl, muteEl, rangeEl, h('span.gap'), statEl)

  // ---- picture ----
  const screen = new Screen(host.device, canvas)
  let shownT = ''
  player = new Player(host, screen, {
    loaded() { fault = null; showFault(); line.load(); montage.loading = montage.load(); fit(); player.on.tick(player.t); chrome(); const d = player.def!; void api.meta({ name, title: d.title, duration: player.duration, format: d.format }).catch(() => {}) },
    frame(f) { line.values(f); stat() },
    tick(t) { let s = clock(t); if ((s += `/${player.duration}/${player.fps}`) !== shownT) { shownT = s; timeEl.textContent = clock(t); frameEl.textContent = `${String(Math.round(t * player.fps)).padStart(4, '0')} / ${Math.round(player.duration * player.fps)}` } line.draw(); montage.tick() },
    state() { fit(); chrome(); line.draw() },
    fault(f) { void report(f) },
  })
  player.loop = loopOn.get(); player.mute(muted.get())
  const line = new Timeline(player); line.showParams = paramsOn.get()
  // shots: the text in the editor is what gets cut, so unsaved words are not lost
  const past: string[] = [], put = async (text: string) => { editor.patch(text); await run() }
  const montage = new Montage(player, { source: () => editor.text, name: () => name, picture: s => projects.picture(s), open: s => void open(s), scenes: () => scenes.filter(s => s.name !== name && !s.film),
    async edit(op: Op) { const text = editor.text; let r; try { r = await api.montage(name, text, op) } catch (e: any) { void report({ message: e.message }); throw e } if (r.source === text) return; past.push(text); await put(r.source) } })
  const editor = new Editor(editEl, { change: () => { dirty = editor.text !== saved; chrome() }, run: () => void run(), nudge: () => { clearTimeout(nudgeTimer); nudgeTimer = setTimeout(() => void run(), 160) }, words })
  let nudgeTimer: any
  const sheet = new RenderSheet(player, async () => { if (dirty) await run(); return !fault }, f => showFile({ file: f }))
  const projects = new Projects({ open: n => (n === name && !fault ? showProjects(false) : void open(n)), make: () => create({ source: TEMPLATES.points.source }, 'new project'), film: () => newFilm(), duplicate: n => create({ from: n }, 'duplicate as', `${n}-2`), rename: n => rename(n), trash: n => void trash(n), closed: () => showProjects(false) })
  function showProjects(on: boolean) {
    if (on === projects.on || (!on && !name)) return
    if (on) { player.pause(); viewer.close(true); if (view !== 'split') setView(view); projects.open(name) } else projects.close()
    app.dataset.projects = on ? 'on' : 'off'; chrome(); if (!on) { (document.activeElement as HTMLElement)?.blur(); fit() }
  }
  async function trash(n: string) {
    try { await api.trash(n) } catch (e: any) { return void report({ message: e.message }) }
    if (n === name) { player.pause(); name = ''; dirty = false; history.replaceState(null, '', '#'); chrome() }
  }
  fill(app, top, projects.el, h('main', null, drawer, left, rule, pane), bar, montage.el, line.el, h('div.hair', null, hair))

  function fit() {
    const [W, H] = player.r ? [player.r.W, player.r.H] : player.size(), r = stage.getBoundingClientRect(), pad = view === 'picture' ? 0 : 24, k = Math.min((r.width - pad * 2) / W, (r.height - pad * 2) / H); if (!(k > 0)) return
    const d = devicePixelRatio || 1, w = Math.round(W * k * d), hh = Math.round(H * k * d)
    canvas.style.width = `${w / d}px`; canvas.style.height = `${hh / d}px`
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; player.redraw() }
  }
  new ResizeObserver(fit).observe(stage)
  const setSplit = (x: number) => { const v = Math.max(0.15, Math.min(0.8, x)); split.set(v); app.style.setProperty('--split', String(v)) }; setSplit(split.get())
  drag(rule, () => { const m = pane.parentElement!.getBoundingClientRect(); return e => { const off = drawerOn.get() ? drawer.offsetWidth : 0; setSplit((e.clientX - m.left - off) / (m.width - off)) } })
  rule.ondblclick = () => setSplit(0.46)

  // ---- words ----
  function stat() { const s = player.status; statEl.textContent = !s.W ? '' : `${s.waiting ? 'catching up   ' : player.playing ? `${s.fps} fps   ` : s.refining ? 'refining   ' : ''}${s.W} × ${s.H}   ${s.scale === 1 && s.quality === 1 ? 'full' : `scale ${s.scale}   samples ${s.quality}`}` }
  function chrome() {
    nameEl.textContent = name; nameEl.hidden = !name; nameEl.classList.toggle('on', !projects.on); allEl.classList.toggle('on', projects.on); listEl.hidden = noteEl.hidden = projects.on; listEl.classList.toggle('on', drawerOn.get())
    noteEl.textContent = !linked ? 'server is gone' : compiling ? 'compiling' : dirty ? 'edited' : player.solo !== null ? `solo ${layerName(player.solo)}` : player.def?.title && player.def.title !== name ? player.def.title : ''
    formatEls.forEach((e, i) => e.classList.toggle('on', FORMATS[i] === player.formatName)); qualityEls.forEach((e, i) => e.classList.toggle('on', QUALITY[i][1] === player.quality))
    playEl.textContent = player.playing ? 'pause' : 'play'; playEl.classList.add('on'); loopEl.classList.toggle('on', player.loop); muteEl.classList.toggle('on', !muted.get()); muteEl.hidden = !player.r || !!player.r.audio.silent
    rangeEl.textContent = player.range ? `${player.range[0].toFixed(2)} – ${player.range[1].toFixed(2)}` : ''; rangeEl.hidden = !player.range
    if (shownT === '') player.on.tick(player.t)
    document.title = name ? `${name} · moonview` : 'moonview'; stat(); progress()
  }
  function progress() {
    const j = jobs.find(j => j.state === 'running'), k = jobs.filter(j => j.state === 'queued').length
    renderEl.textContent = j ? `render ${progressText(j)}${k ? `  +${k}` : ''}` : 'render'; renderEl.classList.toggle('on', !!j); hair.style.width = j?.total ? `${j.done / j.total * 100}%` : '0'
  }
  const layerName = (i: number) => { const l = player.def?.layers?.filter(Boolean)[i]; return l ? l.name ?? `${l.kind} ${i + 1}` : '' }
  function words() { return Object.entries(player.core ?? {}).map(([label, v]) => ({ label, detail: typeof v === 'function' ? '()' : '' })) }

  // ---- faults ----
  function locate(f: Fault, line?: number): number | null {
    if (line) return line
    const src = editor.text, lines = src.split('\n'), at = f.stack?.match(new RegExp(`/scenes/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.js[^:\\s]*:(\\d+)`)); if (at) return Number(at[1])
    const w = f.message.match(/^>\s*\d+ \| (.*)$/m)?.[1].trim(); if (w) { const i = lines.findIndex(l => l.trim() === w), j = i >= 0 ? i : lines.findIndex(l => l.includes(w)); if (j >= 0) return j + 1 }
    const d = f.message.match(/Identifier '(\w+)' has already/)?.[1]; if (d) { const i = lines.findLastIndex(l => new RegExp(`\\b(const|let|var|function|class)\\b.*\\b${d}\\b`).test(l)); if (i >= 0) return i + 1 }
    const x = f.message.match(/export named '(\w+)'/)?.[1]; if (x) { const i = lines.findIndex(l => new RegExp(`\\b${x}\\b`).test(l)); if (i >= 0) return i + 1 }
    return null
  }
  async function report(f: Fault) {
    let ln: number | undefined
    if (/dynamically imported module|Importing a module script failed/.test(f.message) || f.stack?.startsWith('SyntaxError')) { const d = await api.diagnose(name).catch(() => null); if (d && !d.ok) { f = { message: d.message }; ln = d.line } }
    f = { ...f, message: f.message.replace(/The requested module '\S*src\/core\/index\.[jt]s\S*'/, "'moonview'").replace(/\S*\/@fs\S*\/(scenes\/[^?'\s]+)\?n=\w+/g, '$1') }
    fault = f; faultAt = locate(f, ln); showFault(); chrome()
  }
  let gpuSeen = 0
  function gpuFault(m: string) { if (performance.now() - gpuSeen < 1000) return; gpuSeen = performance.now(); void report({ message: `GPU: ${m}` }) }
  function showFault() {
    const was = faultEl.hidden; faultEl.hidden = !fault; editor.fault(fault ? faultAt : null); if (!fault) return
    fill(faultEl, h('div.line', null, h('span.warm', null, faultAt ? `line ${faultAt}` : 'error'), h('span.dimmer', null, player.r ? 'the last good picture is still running' : ''), h('span.gap'), faultAt ? btn('go to line', () => editor.reveal(faultAt!)) : null, btn('close', () => { faultEl.hidden = true })), h('pre', null, fault.message)); if (was) faultEl.scrollTop = 0
  }

  // ---- scenes ----
  async function compile() { compiling++; chrome(); try { return await player.load(name, saved) } finally { compiling--; chrome() } }
  async function open(next: string, t?: number) {
    if (dirty && name) { if (disk !== null) { diskEl.hidden = false; return } await api.write(name, (saved = editor.text)); dirty = false }
    let s; try { s = await api.read(next) } catch (e: any) { fault = { message: e.message }; faultAt = null; return showFault() }
    viewer.close(true); name = next; past.length = 0; showProjects(false); saved = s.source; dirty = false; disk = null; diskEl.hidden = true; fault = null; showFault(); editor.open(saved); history.replaceState(null, '', `#${encodeURIComponent(name)}`); drawDrawer(); chrome()
    // until it runs, its own picture instead of the previous project
    const pic = projects.picture(name); fill(veilEl, pic ? h('img' as string, { src: pic, alt: '' }) : null, h('span.dimmer', null, `opening ${name}`)); veilEl.hidden = false
    let ok; try { ok = await compile() } finally { if (name === next) veilEl.hidden = true }
    if (ok && t) player.seek(t)
  }
  async function run() {
    if (!name) return
    clearTimeout(nudgeTimer); const text = editor.text
    if (text !== saved || disk !== null) { const before = saved; saved = text; dirty = false; disk = null; diskEl.hidden = true; try { await api.write(name, text) } catch (e: any) { saved = before; dirty = true; return report({ message: `could not save: ${e.message}` }) } }
    await compile()
  }
  async function fromDisk() {
    let s; try { s = await api.read(name) } catch { return }
    if (s.source === saved) return
    if (dirty) { disk = s.source; diskEl.hidden = false; return }
    saved = s.source; editor.patch(saved); await compile()
  }
  fill(diskEl, h('div.line', null, h('span', null, 'changed on disk'), h('span.gap'), btn('take theirs', () => { if (disk === null) return; saved = disk; disk = null; dirty = false; diskEl.hidden = true; editor.patch(saved); void compile() }), btn('keep mine', () => void run())))
  const create = (o: { from?: string; source?: string }, label: string, dflt = '') => ask(label, dflt, async v => { const n = v.trim().replace(/\.js$/, '').replace(/\s+/g, '-'); await api.create({ name: n, ...o }); void open(n) })
  /** a film starts with one scene; the others join in its montage */
  const newFilm = () => palette(scenes.filter(s => !s.film).map(s => ({ label: s.name, note: s.about, run: () => ask('new film', '', async v => { const n = v.trim().replace(/\.js$/, '').replace(/\s+/g, '-'); await api.film(n, [s.name]); void open(n) }) })), '', 'which scene opens the film?')
  const rename = (old = name) => ask('rename to', old, async v => { const n = v.trim().replace(/\.js$/, '').replace(/\s+/g, '-'); if (n === old) return; if (old === name && dirty) await run(); await api.rename(old, n); if (old !== name) return; name = n; player.name = n; history.replaceState(null, '', `#${encodeURIComponent(n)}`); drawDrawer(); chrome() })

  // ---- pictures, videos, scans ----
  /** a file from media/ becomes a constant of the scene, right under its imports */
  function bring(file: string) {
    if (!name || editor.text.includes(`'${file}'`)) return
    let t = editor.text, id = file.replace(/\.\w+$/, '').replace(/[^\w]+(\w)?/g, (_, c) => (c ?? '').toUpperCase()).replace(/^(?=\d)/, 'm') || 'picture'; while (new RegExp(`\\b${id}\\b`).test(t)) id += '2'
    t = t.replace(/import\s*\{([^}]*)\}\s*from\s*(['"])moonview\2/, (all, l) => (/\bmedia\b/.test(l) ? all : all.replace(l, `${l.trimEnd().replace(/,$/, '')}, media${/\s$/.test(l) ? ' ' : ''}`)))
    const at = [...t.matchAll(/^import .*$/gm)].at(-1), i = at ? at.index + at[0].length : 0; t = `${t.slice(0, i)}\n\nconst ${id} = await media('${file}')${t.slice(i)}`
    showProjects(false); if (view === 'picture') setView('split'); editor.patch(t); dirty = true; chrome()
  }
  const fromPicture = (file: string) => create({ source: TEMPLATES.picture.source.replaceAll('PICTURE', file) }, 'new project')
  const veil = h('div.drop', { hidden: true }, h('span', null, 'drop to add to media')); document.body.append(veil)
  const carries = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
  addEventListener('dragover', e => { if (carries(e)) { e.preventDefault(); veil.hidden = false } })
  addEventListener('dragleave', e => { if (!e.relatedTarget) veil.hidden = true })
  addEventListener('drop', async e => {
    veil.hidden = true; if (!carries(e)) return; e.preventDefault(); const files = [...e.dataTransfer!.files]; if (!files.length) return
    const inside = !projects.on && !!name; kind.set('media'); drawerOn.set(true); drawDrawer(); let last = ''
    for (const f of files) { try { last = (await api.addMedia(f)).file; if (inside) bring(last) } catch (x: any) { void report({ message: x.message }) } }
    if (!inside && last && !/\.(stl|ply|obj|glb)$/i.test(last)) fromPicture(last)
  })

  // ---- drawer ----
  const showFile = (o: { file: string; size?: number }) => { player.pause(); if (view === 'editor') setView('split'); viewer.open(outputs.find(x => x.file === o.file) ?? o); drawDrawer() }
  function toggleDrawer() { drawerOn.set(!drawerOn.get()); drawDrawer(); chrome() }
  function drawDrawer() {
    drawer.hidden = !drawerOn.get() || view === 'picture'; app.style.setProperty('--nav', drawer.hidden ? '0px' : '264px'); if (drawer.hidden) return
    const live = jobs.filter(j => j.state === 'running' || j.state === 'queued' || j.state === 'failed'), top = drawer.scrollTop, films = kind.get() === 'films', mine = kind.get() === 'media', files = mine ? [] : outputs.filter(o => /\.png$/.test(o.file) !== films)
    fill(drawer, h('div.line.head', null, h('span', null, 'projects'), h('span.gap'), btn('new', () => create({ source: TEMPLATES.points.source }, 'new project'))),
      scenes.map(s => h('div.entry' + (s.name === name ? '.on' : ''), { onclick: () => void open(s.name), title: s.title ?? '' }, h('span.name', null, s.name), h('span.dimmer', null, s.duration ? span(s.duration) : ''))), !scenes.length && h('div.entry.none', null, 'none yet'),
      h('div.line.head', null, ...(['films', 'stills', 'media'] as const).map(k => h('button' + (kind.get() === k ? '.sel' : ''), { onclick: () => { kind.set(k); drawDrawer() } }, k))), live.map(jobLine), files.map(o => h('div.entry' + (viewer.on && viewer.file === o.file ? '.on' : ''), { onclick: () => showFile(o), title: o.file }, h('span.name', null, o.file), h('span.dimmer', null, bytes(o.size)))), mine ? media.map(m => h('div.entry', { onclick: () => bring(m.file), title: `${m.file}   ${bytes(m.size)}\nadd to the scene: await media('${m.file}')` }, h('span.name', null, m.file), h('span.dimmer', null, looking.includes(m.file) ? 'looking' : m.kind === 'scan' ? '3D' : m.faces ? `${m.faces} face${m.faces > 1 ? 's' : ''}` : m.kind === 'video' ? 'video' : ''))) : null, mine && !media.length && h('div.entry.none', null, 'drop pictures, videos or 3D scans here'), !mine && !files.length && !live.length && h('div.entry.none', null, 'none yet'))
    drawer.scrollTop = top
  }

  // ---- commands ----
  function setView(v: typeof view) { view = view === v ? 'split' : v; app.dataset.view = view; drawDrawer(); if (view === 'editor') editor.view.focus(); else if (view === 'picture') (document.activeElement as HTMLElement)?.blur(); fit() }
  function setLoop(l: boolean) { loopOn.set(l); player.setLoop(l) }
  function setMute(m: boolean) { muted.set(m); player.mute(m); chrome() }
  const mark = (side: 0 | 1) => { const r: [number, number] = [...player.inOut]; r[side] = player.t + (side ? 1 / player.fps : 0); player.setRange(r[1] > r[0] ? r : side ? [0, r[1]] : [r[0], player.duration]); line.statics() }
  const commands = (): Command[] => [
    { label: projects.on ? 'back to the project' : 'all projects', key: 'g', run: () => showProjects(!projects.on) },
    ...scenes.filter(s => s.name !== name).map(s => ({ label: `open ${s.name}`, note: s.title, run: () => void open(s.name) })),
    ...Object.entries(TEMPLATES).filter(([k]) => k !== 'picture' || media.some(m => m.kind !== 'scan')).map(([k, t]) => ({ label: `new project from ${k}`, note: t.note, run: k === 'picture' ? () => palette(media.filter(m => m.kind !== 'scan').map(m => ({ label: m.file, note: m.kind, run: () => fromPicture(m.file) })), '', 'which picture?') : () => create({ source: t.source }, 'new project') })),
    { label: 'new film from scenes', note: 'shots, transitions, one timeline', run: newFilm },
    ...(montage.on ? [{ label: 'add shot', key: 'a', run: () => montage.add() }, { label: 'split shot here', key: 'c', run: () => montage.split() }, { label: 'remove shot', key: 'delete', run: () => montage.remove() }] : []),
    ...(name ? [{ label: 'duplicate project', run: () => create({ from: name }, 'duplicate as', `${name}-2`) }, { label: 'rename project', run: () => rename() }, { label: 'move project to trash', run: () => void trash(name).then(() => showProjects(true)) }, { label: 'save and run', key: 'cmd enter', run: () => void run() }, { label: 'render', key: 'r', run: () => sheet.open() }] : []),
    { label: player.playing ? 'pause' : 'play', key: 'space', run: () => void player.toggle() },
    ...FORMATS.map((f, i) => ({ label: `format ${f}`, key: String(i + 1), run: () => void player.setFormat(f).then(chrome) })), ...QUALITY.map(([l, q]) => ({ label: `quality ${l}`, run: () => void player.setQuality(q).then(chrome) })),
    { label: 'picture only', key: 'f', run: () => setView('picture') }, { label: 'editor only', key: 'e', run: () => setView('editor') }, { label: 'fullscreen picture', run: () => { if (view !== 'picture') setView('picture'); void document.documentElement.requestFullscreen() } },
    { label: drawerOn.get() ? 'hide files' : 'show files', key: 'd', run: toggleDrawer }, { label: paramsOn.get() ? 'hide params' : 'show params', key: 'p', run: toggleParams }, { label: 'write', note: 'focus the editor', key: 'enter', run: () => { if (view === 'picture') setView('split'); editor.view.focus() } },
    { label: 'in point here', key: 'i', run: () => mark(0) }, { label: 'out point here', key: 'o', run: () => mark(1) }, { label: 'clear range', key: 'x', run: () => { player.setRange(null); line.statics() } }, { label: player.loop ? 'loop off' : 'loop on', key: 'l', run: () => setLoop(!player.loop) }, { label: muted.get() ? 'sound on' : 'sound off', key: 'm', run: () => setMute(!muted.get()) },
    ...(player.solo !== null ? [{ label: 'solo off', key: 's', run: () => void player.setSolo(null).then(chrome) }] : []), ...(player.def?.layers ?? []).filter(Boolean).map((_, i) => ({ label: `solo ${layerName(i)}`, note: 'this layer alone', run: () => void player.setSolo(i).then(chrome) })),
    { label: 'nudge number under the cursor', key: 'alt up / down', run: () => editor.view.focus() },
  ]
  function toggleParams() { paramsOn.set(!paramsOn.get()); line.showParams = paramsOn.get(); line.layout() }
  addEventListener('keydown', e => {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
    if (mod && k === 'k') { e.preventDefault(); return overlayOpen() ? closeOverlay() : palette(commands()) }
    if (mod && (k === 's' || k === 'enter')) { if (!e.defaultPrevented) { e.preventDefault(); if (!overlayOpen()) void run() } return }
    if (projects.on && !mod && !overlayOpen()) return projects.focus()
    if (mod && k === 'z' && !e.shiftKey && !projects.on && !overlayOpen() && past.length && e.target === document.body) { e.preventDefault(); return void put(past.pop()!) } // the last cut
    if (mod || e.altKey || overlayOpen() || editor.view.dom.contains(e.target as Node) || /^(INPUT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return
    if (viewer.on) { if (k === 'escape') { viewer.close(); drawDrawer(); e.preventDefault(); return } if (k === ' ') { e.preventDefault(); return viewer.toggle() } }
    const on: Record<string, () => void> = {
      ' ': () => void player.toggle(), arrowleft: () => player.step(e.shiftKey ? -Math.round(player.fps) : -1), arrowright: () => player.step(e.shiftKey ? Math.round(player.fps) : 1), home: () => player.seek(player.inOut[0]), end: () => { player.pause(); player.seek(player.inOut[1]) },
      g: () => showProjects(true), f: () => setView('picture'), e: () => setView('editor'), d: toggleDrawer, p: toggleParams, r: () => { if (name) sheet.open() }, l: () => setLoop(!player.loop), m: () => setMute(!muted.get()), i: () => mark(0), o: () => mark(1), x: () => { player.setRange(null); line.statics() }, s: () => { if (player.solo !== null) void player.setSolo(null).then(chrome) },
      ...(montage.on ? { a: () => montage.add(), c: () => montage.split(), backspace: () => montage.remove(), delete: () => montage.remove() } : {}),
      enter: () => { if (view === 'picture') setView('split'); editor.view.focus() }, escape: () => { if (view !== 'split') setView(view) }, '?': () => palette(commands()), '/': () => palette(commands()),
      ...Object.fromEntries(FORMATS.map((f, i) => [String(i + 1), () => void player.setFormat(f).then(chrome)])),
    }
    if (on[k]) { e.preventDefault(); on[k]() }
  })
  addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); sessionStorage.setItem('moon.at', JSON.stringify({ name, t: player.t, format: player.format })) })

  // ---- disk ----
  let first = true, relink: any
  listen({
    link(up) { linked = up; chrome() },
    scenes(s) {
      scenes = s; projects.set({ scenes: s }); drawDrawer(); if (!first) return; first = false
      const at = JSON.parse(sessionStorage.getItem('moon.at') ?? 'null'), want = decodeURIComponent(location.hash.slice(1)) || window.MOON.scene || at?.name, go = scenes.some(s => s.name === want) ? want : ''
      if (go) void open(go, at?.name === go ? at.t : 0).then(() => { if (at?.name === go && at.format) void player.setFormat(at.format).then(chrome) }); else showProjects(true)
    },
    outputs(o) { outputs = o; projects.set({ films: o }); drawDrawer() },
    media(m) { media = m.list; looking = m.looking; if (kind.get() === 'media') drawDrawer(); if (name && m.changed.some(f => editor.text.includes(f))) { clearTimeout(relink); relink = setTimeout(() => void compile(), 250) } },
    posters(p) { projects.set({ posters: p }) },
    jobs(j) { jobs = j; sheet.set(j); progress(); drawDrawer() },
    async show(s) {
      if (s.scene && s.scene !== name) await open(s.scene)
      if (!name) return
      showProjects(false); viewer.close(); if (s.format) await player.setFormat(s.format)
      if (s.t !== undefined) { player.pause(); player.seek(Math.max(0, Math.min(player.duration, s.t))) }
      if (s.play !== undefined && s.play !== player.playing) void player.toggle()
      chrome()
    },
    files(f) {
      if (f.scenes.includes(name)) void fromDisk()
      else if (name && (f.core || f.scenes.some(s => /[^\w-]/.test(s) || editor.text.includes(s)))) { clearTimeout(relink); relink = setTimeout(() => void compile(), 250) } // the engine, or a file this scene imports
    },
  })
  ;(window as any).studio = { player, editor, open, projects }
  chrome()
}
void boot()
