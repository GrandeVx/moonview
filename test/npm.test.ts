// The npm package: JavaScript only, and the pictures of the demos arrive when a scene asks for them.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { execFile, execFileSync } from 'node:child_process'

const ROOT = path.resolve(import.meta.dirname, '..'), tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'moon npm '))), pkg = path.join(tmp, 'pkg'), home = path.join(tmp, 'films')
let asked: string[] = [], spoil = false
const server = http.createServer((q, r) => { const f = decodeURIComponent(q.url!); asked.push(f); const p = path.join(ROOT, 'media', f); if (!fs.existsSync(p)) return void r.writeHead(404).end(); r.end(spoil ? 'not it' : fs.readFileSync(p)) })
await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok)); const at = `http://127.0.0.1:${(server.address() as any).port}`
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }) })
const moon = (...a: string[]) => new Promise<{ code: number; out: string }>(ok => execFile(process.execPath, [path.join(pkg, 'bin/moon.mjs'), '--home', home, ...a], { env: { ...process.env, MOON_GALLERY: at } }, (e, out, err) => ok({ code: e ? 1 : 0, out: out + err })))

test('the package: no TypeScript, no pictures, and it works', async () => {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/npm.mjs'), pkg]); fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(pkg, 'node_modules'))
  const files = fs.readdirSync(pkg, { recursive: true }) as string[]; assert.ok(!files.some(f => !f.startsWith('node_modules') && /\.(ts|jpg|mp4|ply)$/.test(f))); assert.ok(files.includes('src/core/index.js') && files.includes('LICENSE'))
  assert.equal(JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).private, undefined)
  assert.equal((await moon('init', home)).code, 0)
  const l = JSON.parse((await moon('media', '--json')).out); assert.equal(l.length, 17); assert.ok(l.every((m: any) => m.away && m.gallery))
})
test('a picture of the demos is downloaded once, and only if it is the right one', async () => {
  fs.writeFileSync(path.join(home, 'scenes/a.js'), `import { scene, media, picture } from 'moonview'\nconst p = await media('prophet.jpg')\nexport default scene({ duration: 1, layers: [picture(p)] })\n`)
  const still = () => moon('still', 'a', '-t', '0', '--scale', '.1', '-o', path.join(tmp, 'a.png')); spoil = true
  const bad = await still(); assert.equal(bad.code, 1); assert.match(bad.out, /not the file that was expected/); spoil = false; asked = []
  const good = await still(); assert.equal(good.code, 0, good.out); assert.deepEqual(asked, ['/.look/prophet.jpg.json', '/prophet.jpg']); asked = []
  assert.equal((await still()).code, 0); assert.deepEqual(asked, [])
})
