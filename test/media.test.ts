import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createCanvas } from '@napi-rs/canvas'

const home = (process.env.MOON_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moon-media-'))); after(() => fs.rmSync(home, { recursive: true, force: true }))
const { nodeHost } = await import('../src/node/host.ts'), { makeRenderer, Reader, stats } = await import('../src/node/render.ts'), M = await import('../src/node/media.ts'), { look } = await import('../src/node/look.ts')
const { parseScan, retime, placed, shrink } = await import('../src/core/media.ts'), { scene, media, picture, pictures, points, forms, placeOf, packFrames, palette, group, toneOf, mediaFrom, field } = await import('../src/core/index.ts')
const W = 180, H = 320, make = async (def: any) => makeRenderer(await nodeHost(), def, { W, H, quality: 1 }), shot = async (r: any, t = 0) => { await r.still(t); return new Reader(r).grab() }
const dir = path.join(home, 'media'); fs.mkdirSync(dir, { recursive: true })
/** a grey card with a white dot at each eye and a black band below */
const card = (file: string, w: number, h: number, eyes: number[], bg = '#404040') => { const c = createCanvas(w, h), g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; for (const i of [0, 2]) { g.beginPath(); g.arc(eyes[i] * w, eyes[i + 1] * h, w * .03, 0, 7); g.fill() } fs.writeFileSync(path.join(dir, file), c.toBuffer('image/png')); return path.join(dir, file) }
const EA = [.3, .4, .6, .4], EB = [.45, .55, .7, .65]
const a = card('a.png', 400, 600, EA), b = card('b.png', 900, 500, EB, '#a06040')
await look(a, { eyes: EA }); await look(b, { eyes: EB, mark: { hand: [.2, .8] } })
/** brightest place in half of the frame */
const px = (d: Buffer, x: number, y: number) => { const k = (Math.round(y) * W + Math.round(x)) * 4; return [d[k], d[k + 1], d[k + 2]] }

test('eyes set by hand put two different pictures in the same place', async () => {
  const A = await media('a.png'), B = await media('b.png'), s = { pin: 'eyes', at: [0.1, .2], size: .8, angle: .1 }
  const r = await make(scene({ duration: 2, look: { grain: 0, vignette: 0 }, layers: [pictures([A, B], { ...s, k: f => (f.t < 1 ? 0 : 1) })] }))
  for (const [m, t] of [[A, 0], [B, 1.5]] as const) { const d = await shot(r, t), fr = await r.still(t), on = placeOf(m, s, fr); for (const e of ['eyeL', 'eyeR']) { const [x, y] = on(e), v = px(d, W / 2 + x * W / 2, H / 2 - y * W / 2); assert.ok(v[0] > 235, `${m.file} ${e} at ${x},${y}: ${v}`) } }
  const f = await r.still(0), p = placeOf(A, s, f)('eyeL'), q = placeOf(B, s, f)('eyeL'); assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-9); assert.ok(Math.abs(Math.hypot(...['eyeL', 'eyeR'].map(k => placeOf(B, s, f)(k)).reduce((u, v) => [v[0] - u[0], v[1] - u[1]])) - .8) < 1e-9)
  assert.ok(placed(B, { pin: 'hand' }, f).size > 0); assert.throws(() => placeOf(A, { pin: 'tail' }, f), /no point "tail".*--mark tail/s)
})
test('a photograph is itself on screen, whatever the look, and as points too', async () => {
  const A = await media('b.png'), at = [W * .5, H * .2]
  for (const look of [{ exposure: 1.7 }, { curve: 'log' as const }, { gamma: .8 }]) { const v = px(await shot(await make(scene({ duration: 1, look: { grain: 0, vignette: 0, ...look }, layers: [picture(A)] }))), at[0], at[1]); [160, 96, 64].forEach((c, i) => assert.ok(Math.abs(v[i] - c) < 4, `${JSON.stringify(look)} ${v}`)) }
  const flat = scene({ duration: 1, look: { grain: 0, vignette: 0 }, layers: [points(forms.photo(A, { by: 'area', n: 8e6 }), { rgb: true })] }), d = await shot(await make(flat)); let s = [0, 0, 0]; for (let y = 40; y < 60; y++) for (let x = 60; x < 120; x++) s = s.map((q, i) => q + px(d, x, y)[i] / 1200)
  ;[160, 96, 64].forEach((c, i) => assert.ok(Math.abs(s[i] - c) < 12, `points: ${s}`))
  const bw = px(await shot(await make(scene({ duration: 1, look: { grain: 0, vignette: 0 }, layers: [picture(A, { bw: 1, filter: 'red' })] }))), at[0], at[1]); assert.ok(bw[0] === bw[1] && bw[0] > 145, `${bw}`)
})
test('a palette on one layer leaves the others alone and shows its own colours', async () => {
  const A = await media('b.png'), d = await shot(await make(scene({ duration: 1, look: { grain: 0, vignette: 0 }, layers: [group([picture(A)], { post: [palette({ ramp: [[0, [0, .4, .8]], [1, [0, .4, .8]]] })] })] }))), v = px(d, 90, 60)
  ;[0, 102, 204].forEach((c, i) => assert.ok(Math.abs(v[i] - c) < 5, `${v}`))
})
test('a picture as numbers, numbers as a picture, and as data of a field', async () => {
  const A = await media('a.png'), s = { pin: 'eyes', at: [.1, .2], size: .8 }, see = toneOf(A, s), [x, y] = [.1 - .4, .2]
  assert.ok(see(x, y) > .95 && Math.abs(see(x, y + .2) - 64 / 255) < .02 && see(9, 9) === 0, `${see(x, y)} ${see(x, y + .2)}`); assert.ok(toneOf(A, s, { soft: .3 })(x, y) < .6)
  const m = mediaFrom({ width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]) }), look = { grain: 0, vignette: 0 }, d = await shot(await make(scene({ duration: 1, look, params: { eye: f => placeOf(A, s, f)('eyeL') }, layers: [picture(m, { size: 4 })] })))
  assert.deepEqual([px(d, 10, 160).map(v => v > 128), px(d, 170, 160).map(v => v > 128)], [[true, false, false], [false, false, true]])
  const e = px(await shot(await make(scene({ duration: 1, look, layers: [field('col=DATA[D0+1u].xyz*f32(DN); a=1.;', { data: new Float32Array([9, 9, 9, 9, 0, 1, 0, 0]) })] }))), 90, 160); assert.ok(e[0] < 5 && e[1] > 200, `${e}`)
})
test('what was seen at one frame rate is read at another', () => {
  const face = (x: number) => ({ box: [x, 0, .1, .1], eyeL: [x, 0], eyeR: [x + .1, 0], nose: [x, 0], mouth: [x, 0] }) as any
  const m = { clip: { fps: 30, from: 0, frames: 60 }, frames: Array.from({ length: 60 }, (_, i) => [face(i / 100)]), tracks: [{ id: 7, from: 30, xy: Array.from({ length: 30 }, (_, i) => [i / 100, .5] as [number, number]) }] }
  assert.equal(retime(m, 30, 0, 60), m); const r = retime(m, 10, 1, 10); assert.equal(r.frames!.length, 10); assert.ok(Math.abs(r.frames![3][0].eyeL[0] - .39) < 1e-9); assert.equal(r.tracks![0].from, 0); assert.ok(Math.abs(r.tracks![0].xy[2][0] - .06) < 1e-9)
})
test('scans: the same tetrahedron from every format', () => {
  const P = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], F = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]], bytes = (s: string | Uint8Array) => { const b = typeof s === 'string' ? new TextEncoder().encode(s) : s; return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }
  const area = (m: { positions: Float32Array; indices: Uint32Array }) => { let s = 0; for (let i = 0; i < m.indices.length; i += 3) { const [a, b, c] = [0, 1, 2].map(k => m.positions.subarray(m.indices[i + k] * 3, m.indices[i + k] * 3 + 3)), u = [0, 1, 2].map(k => b[k] - a[k]), v = [0, 1, 2].map(k => c[k] - a[k]); s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2 } return s }, want = 1.5 + Math.sqrt(3) / 2
  const stl = Buffer.alloc(84 + 200); stl.writeUInt32LE(4, 80); F.forEach((f, i) => f.forEach((j, k) => P[j].forEach((x, c) => stl.writeFloatLE(x, 84 + i * 50 + 12 + k * 12 + c * 4))))
  const ply = `ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 4\nproperty list uchar int vertex_indices\nend_header\n${P.map(p => p.join(' ')).join('\n')}\n${F.map(f => `3 ${f.join(' ')}`).join('\n')}\n`, obj = `${P.map(p => `v ${p.join(' ')}`).join('\n')}\n${F.map(f => `f ${f.map(i => `${i + 1}/1/1`).join(' ')}`).join('\n')}`
  const asc = `solid x\n${F.map(f => `facet normal 0 0 0\nouter loop\n${f.map(j => `vertex ${P[j].join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid x`
  for (const [e, s] of [['stl', stl], ['stl', asc], ['ply', ply], ['obj', obj]] as const) assert.ok(Math.abs(area(parseScan(bytes(s), e)) - want) < 1e-5, e)
})
test('files: names stay apart, a video is a pack of numbered pictures', async () => {
  const p = M.addMedia(a); assert.equal(path.basename(p), 'a-2.png'); assert.equal(path.basename(M.freeName('../../è una (foto).JPG')), 'e-una-foto.JPG'); assert.equal(M.marksOf(a)!.faces![0].hand, true); assert.throws(() => M.mediaFile('none.jpg'), /media not found/); assert.ok(M.mediaFile('curly.jpg').endsWith('media/curly.jpg'))
  const pack = packFrames([new Uint8Array([1, 2]), new Uint8Array([3])], 12); assert.equal(new TextDecoder().decode(pack.subarray(0, 6)), 'MOONV1')
  const v = await media('herd.mp4', { fps: 10, from: 2, dur: 1, size: 160 }); assert.equal(v.frames, 10); assert.equal(v.width, 160); assert.equal(v.at(1.25), 2); assert.equal(v.marks.frames!.length, 10)
  const one = shrink({ width: 2, height: 2, data: new Uint8ClampedArray([0, 0, 0, 255, 100, 0, 0, 255, 100, 0, 0, 255, 200, 0, 0, 255]) }, 1, 1); assert.deepEqual([...one.data], [100, 0, 0, 255])
})
