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
test('settings', () => { json('config', 'mbps', '12'); assert.equal(json('config').mbps, '12'); json('config', 'mbps', 'default'); assert.deepEqual(json('config'), {}); fails(/no setting/, 'config', 'nope', '1'); fails(/not a number/, 'config', 'crf', 'x') })
test('the studio: one per instance, found and closed from anywhere', async () => {
  const a = json('ui', 'a', '-d', '-p', '4977'); assert.equal(a.url, 'http://127.0.0.1:4977/#a'); assert.equal(json('ui').url, 'http://127.0.0.1:4977/')
  assert.equal((await fetch('http://127.0.0.1:4977/api/scene/a')).status, 200); assert.equal(json('status').studio.url, 'http://127.0.0.1:4977/'); fails(/no window/, 'show', 'a')
  assert.equal(json('stop').stopped, true); assert.equal(json('status').studio, null); assert.equal(json('stop').stopped, false)
})
