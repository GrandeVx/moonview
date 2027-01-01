import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { ROOT } from '../src/node/root.ts'

// Everything runs in a throwaway instance, from a folder that has nothing to do with the program.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moon test '))), home = path.join(tmp, 'My Films'), BIN = path.join(ROOT, 'bin/moon.mjs')
const env = { ...process.env, MOON_HOME: home, EDITOR: '', VISUAL: '' }
const moon = (...a: string[]) => { const r = spawnSync(process.execPath, [BIN, ...a], { cwd: tmp, env, encoding: 'utf8' }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() } }
const json = (...a: string[]) => { const r = moon(...a, '--json'); assert.equal(r.code, 0, r.out + r.err); return JSON.parse(r.out) }
const fails = (re: RegExp, ...a: string[]) => { const r = moon(...a); assert.equal(r.code, 1, `should fail: ${a}`); assert.match(r.err + r.out, re) }
after(() => { moon('stop', '--force'); fs.rmSync(tmp, { recursive: true, force: true }) })

test('an instance is made on request, never by a typo', () => {
  fails(/no MoonView folder/, 'list'); assert.ok(!fs.existsSync(home))
  assert.equal(json('init', home).created, true)
  for (const f of ['scenes/phasor.js', 'sounds', 'out', 'moon.json', 'CLAUDE.md']) assert.ok(fs.existsSync(path.join(home, f)), f)
  fs.appendFileSync(path.join(home, 'scenes/phasor.js'), '// mine'); fs.rmSync(path.join(home, 'scenes/lace.js'))
  assert.equal(json('init', home).created, false)
  assert.match(fs.readFileSync(path.join(home, 'scenes/phasor.js'), 'utf8'), /mine$/); assert.ok(!fs.existsSync(path.join(home, 'scenes/lace.js')))
})
test('scenes: new, cp, mv, cat, path, list', () => {
  const p = json('new', 'a').out; assert.equal(p, path.join(home, 'scenes/a.js')); fails(/already exists/, 'new', 'a'); fails(/not a scene name/, 'new', '../x'); fails(/no template/, 'new', 'z', '--template', 'nope')
  json('new', 'loud', '--template', 'sound'); json('new', 'eye', '--template', 'iris'); json('cp', 'a', 'b'); json('mv', 'b', 'c'); fails(/already exists/, 'mv', 'a', 'c')
  const l = json('list').map((s: any) => s.name); assert.ok(['a', 'c', 'eye', 'loud'].every(n => l.includes(n)) && !l.includes('b'))
  assert.equal(moon('cat', 'a').out, fs.readFileSync(p, 'utf8').trim()); assert.equal(json('path', 'a').path, p); fails(/no film/, 'rm', 'a', 'none.mp4'); assert.ok(fs.existsSync(p)); fails(/scene not found/, 'still', 'ghost')
})
test('cutting: the file is rewritten, the rest of it stays', () => {
  const p = path.join(home, 'scenes/trip.js'), text = () => fs.readFileSync(p, 'utf8'), list = (r: any) => r.shots.map((s: any) => `${s.scene} ${s.start} ${s.dur} ${s.trans?.kind ?? 'cut'}`)
  assert.deepEqual(list(json('new', 'trip', '--shots', 'a,loud,a', '--dur', '2', '--trans', 'light:.5')), ['a 0 2 cut', 'loud 1.5 2 light', 'a 3 2 light'])
  fs.writeFileSync(p, text().replace("{ scene: loud, dur: 2, trans: { kind: 'light', dur: 0.5 } },", "{ scene: loud, dur: 1 + 1, trans: { kind: 'light', dur: 0.5, amount: 2 } }, // loud, — è 🌑\n  // the end"))
  assert.deepEqual(list(json('cut', 'trip', 'move', '2', '1')), ['loud 0 2 light', 'a 2 2 cut', 'a 3.5 2 light']); assert.match(text(), /\[\n  \{ scene: loud, dur: 1 \+ 1, trans: \{ kind: 'light', dur: 0\.5, amount: 2 \} \}, \/\/ loud, — è 🌑\n  \{ scene: a, dur: 2 \},\n  \/\/ the end\n/)
  assert.deepEqual(list(json('cut', 'trip', 'set', '1', '--trans', 'cut', '--dur', '3')), ['loud 0 3 cut', 'a 3 2 cut', 'a 4.5 2 light'])
  const s = json('cut', 'trip', 'split', '4').shots; assert.deepEqual(s.slice(1, 3).map((x: any) => [x.start, x.dur, x.from]), [[3, 1, 0], [4, 1, 1]]); assert.equal(json('cut', 'trip', 'rm', '1').shots.length, 3); assert.doesNotMatch(text(), /loud\.js/)
  json('cp', 'a', 'my-b'); assert.equal(json('cut', 'trip', 'add', 'my-b', '--at', '1').shots[0].scene, 'my-b'); assert.deepEqual(json('mv', 'my-b', 'b2').films, ['trip']); assert.equal(json('cut', 'trip').shots[0].scene, 'b2')
  const was = text(); fails(/no shot 9/, 'cut', 'trip', 'set', '9', '--dur', '1'); fails(/no scene "trip"/, 'cut', 'trip', 'add', 'trip'); fails(/no transition/, 'cut', 'trip', 'set', '1', '--trans', 'x'); fails(/not a film/, 'cut', 'a'); fails(/not a length/, 'cut', 'trip', 'set', '1', '--dur', '0'); assert.equal(text(), was)
})
test('films: names follow the format, tweaks work, results land in the instance', () => {
  const small = ['--scale', '0.1', '--quality', '0.05']
  const r = moon('render', 'a', '-f', '9:16,16:9', '--to', '0.2', '--json', ...small); assert.equal(r.code, 0, r.err)
  assert.deepEqual(r.out.split('\n').map(l => JSON.parse(l).out), ['a.mp4', 'a-16x9.mp4'].map(f => path.join(home, 'out', f)))
  assert.deepEqual(json('films').map((f: any) => f.file).sort(), ['a-16x9.mp4', 'a.mp4'])
  assert.equal(json('info', 'a', '--set', 'k=0.3').params.k, 0.3); fails(/no param "q" — k/, 'still', 'a', '--set', 'q=1'); fails(/no such layer/, 'still', 'a', '--solo', '9'); fails(/unknown format/, 'render', 'a', '-f', '9:16,foo'); fails(/not a number/, 'still', 'a', '-t', 'x')
  json('listen', 'loud', '-o', path.join(home, 'sounds/song.wav'))
  assert.ok(json('info', 'a', '--audio', 'song.wav', '--duration', '3').sound)
  assert.ok(!fs.readdirSync(path.join(home, 'out')).some(f => f.startsWith('.')))
})
test('a render that is stopped leaves the previous film alone', async () => {
  const f = path.join(home, 'out/a.mp4'), before = fs.readFileSync(f), c = spawn(process.execPath, [BIN, 'render', 'a', '--scale', '0.3'], { cwd: tmp, env: { ...env, MOON_PROGRESS: '1' }, stdio: ['ignore', 'ignore', 'pipe'] })
  await new Promise<void>(ok => c.stderr.on('data', d => { if (/"done":[1-9]/.test(String(d))) ok() })); const over = new Promise(ok => c.on('close', ok)); c.kill('SIGINT'); assert.equal(await over, 130)
  assert.ok(before.equals(fs.readFileSync(f))); assert.ok(!fs.readdirSync(path.join(home, 'out')).some(f => f.startsWith('.')))
})
test('posters: one per project, redone only when the scene changes, a broken scene does not stop the others', () => {
  for (const n of fs.readdirSync(path.join(home, 'scenes'))) if (!['a.js', 'c.js'].includes(n)) fs.rmSync(path.join(home, 'scenes', n))
  fs.writeFileSync(path.join(home, 'scenes/bad.js'), 'export default nope(')
  const run = () => { const r = moon('posters', '--json'); assert.equal(r.code, 0, r.err); return r.out.split('\n').map(l => JSON.parse(l)) }
  const first = run(); assert.deepEqual(first.filter(r => r.out).map(r => r.name), ['a', 'c']); assert.ok(first.find(r => r.name === 'bad').error); assert.ok(fs.existsSync(first.at(-1).sheet))
  assert.deepEqual(run().filter(r => r.out), []); const p = path.join(home, 'scenes/a.js'), later = new Date(Date.now() + 5000); fs.utimesSync(p, later, later); assert.deepEqual(run().filter(r => r.out).map(r => r.name), ['a'])
  fs.rmSync(path.join(home, 'scenes/bad.js'))
})
test('films put in a folder of out/ are still found', () => {
  json('new', 'sorted'); json('render', 'sorted', '--dur', '0.2', '--size', '64'); const d = path.join(home, 'out/chosen'); fs.mkdirSync(d); fs.renameSync(path.join(home, 'out/sorted.mp4'), path.join(d, 'sorted.mp4'))
  assert.deepEqual(json('films', 'sorted').map((f: any) => f.file), ['chosen/sorted.mp4']); json('rm', 'chosen/sorted.mp4'); assert.equal(json('films', 'sorted').length, 0); json('rm', 'sorted')
})
test('a pack: films, a page, a zip that opens; again, only what changed', () => {
  json('new', 'packed', '--template', 'field'); fails(/not rendered yet: packed/, 'pack', 'packed'); json('render', 'packed', '--scale', '0.1', '--duration', '0.4')
  const p = json('pack', 'mine=packed', '--title', 'A <b>'), html = fs.readFileSync(p.page, 'utf8'); assert.deepEqual(p.films, ['packed']); assert.match(html, /"chapter":"mine"/); assert.ok(!html.includes('A <b>')); assert.ok(fs.existsSync(path.join(p.out, 'films/packed.jpg')))
  const u = spawnSync('unzip', ['-t', p.zip], { encoding: 'utf8' }); if (!u.error) assert.match(u.stdout, /No errors/)
  const m = () => fs.statSync(path.join(p.out, 'films/packed.mp4')).ctimeMs, was = m(); json('pack', 'mine=packed', '--title', 'A <b>'); assert.equal(m(), was)
  const texts = path.join(tmp, 'texts.json'); fs.writeFileSync(texts, JSON.stringify({ series: { AXM: 'theorems' }, films: [{ scene: 'packed', as: 'AXM-01_packed', code: 'AXM-01', title: 'Packed', series: 'AXM', post: 1, at: .5, text: { en: 'a caption', it: 'un testo' } }] }))
  const t = json('pack', '--texts', texts, '--title', 'to publish', '--no-zip'), page = fs.readFileSync(t.page, 'utf8'); assert.deepEqual(t.films, ['AXM-01_packed']); assert.equal(t.zip, ''); assert.match(page, /"chapter":"AXM   theorems"/); assert.match(page, /un testo/); assert.ok(fs.existsSync(path.join(t.out, 'films/AXM-01_packed.jpg')))
  const q = json('pack', 'mine=packed', '--title', 'A <b>', '--one'), one = fs.readFileSync(q.page, 'utf8'), film = Buffer.from(one.match(/<script type="text\/plain" id="f0">([^<]+)</)![1], 'base64'); assert.match(q.page, /out\/pack-a-b\.html$/); assert.equal(film.toString('latin1', 4, 8), 'ftyp'); assert.match(one, /ONE = true/); assert.ok(one.trimEnd().endsWith('</html>'))
})
test('settings', () => { assert.equal(json('cache').limit, 2e9); json('cache', 'clear'); json('config', 'mbps', '12'); assert.equal(json('config').mbps, '12'); json('config', 'mbps', 'default'); assert.deepEqual(json('config'), {}); fails(/no setting/, 'config', 'nope', '1'); fails(/not a number/, 'config', 'crf', 'x') })
test('the studio: one per instance, found and closed from anywhere', async () => {
  const a = json('ui', 'a', '-d', '-p', '4977'); assert.equal(a.url, 'http://127.0.0.1:4977/#a'); assert.equal(json('ui').url, 'http://127.0.0.1:4977/')
  assert.equal((await fetch('http://127.0.0.1:4977/api/scene/a')).status, 200); assert.equal(json('status').studio.url, 'http://127.0.0.1:4977/'); fails(/no window/, 'show', 'a')
  assert.equal(json('stop').stopped, true); assert.equal(json('status').studio, null); assert.equal(json('stop').stopped, false)
})
