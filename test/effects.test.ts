import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas } from '@napi-rs/canvas'
import { nodeHost } from '../src/node/host.ts'
import { makeRenderer, Reader } from '../src/node/render.ts'
import { scene, field, picture, mediaFrom, dither, onebit, mosh, bokashi, woodblock, inksOf, findBlobs, Follower, blobsOf, paint, flashlight, phosphor } from '../src/core/index.ts'

const W = 180, H = 320, look = { grain: 0, vignette: 0 }, make = async (def: any) => makeRenderer(await nodeHost(), scene({ duration: 4, look, ...def }), { W, H, quality: 1 })
const grab = async (r: any) => new Reader(r).grab(), shot = async (r: any, t = 0) => { await r.still(t); return Uint8Array.from(await grab(r)) }
const mean = (d: ArrayLike<number>, x0 = 0, y0 = 0, x1 = W, y1 = H) => { const s = [0, 0, 0]; let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { for (let c = 0; c < 3; c++) s[c] += d[(y * W + x) * 4 + c]; n++ } return s.map(v => v / n) }
const flat = (c: string, more = '') => field(`col=-log(1.-vec3f(${c})); a=1.;${more}`)
/** a picture from a function of the pixel */
const draw = (w: number, h: number, f: (x: number, y: number) => number[]) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([...f(x, y), 255], (y * w + x) * 4); return { width: w, height: h, data } }
const dots = (list: number[][], w = 100, h = 100) => draw(w, h, (x, y) => (list.some(([a, b, r]) => Math.hypot(x - a, y - b) < r) ? [255, 255, 255] : [0, 0, 0]))

test('one bit: two colours only, and from afar the light of the picture', async () => {
  for (const kind of ['floyd', 'atkinson', 'blue', 'bayer'] as const) {
    const d = await shot(await make({ layers: [flat('.5')], post: [dither({ kind, size: 12, ink: [0, 0, 0], paper: [1, 1, 1] })] })), seen = new Set<number>(); for (let i = 0; i < d.length; i += 4) seen.add(d[i])
    assert.ok([...seen].every(v => v < 3 || v > 252) && seen.size >= 2, `${kind}: ${[...seen]}`)
    if (kind === 'floyd') assert.ok(Math.abs(mean(d)[0] / 255 - .5 ** 2.2) < .02, `floyd ${mean(d)[0] / 255}`) // light, not signal
  }
  const s = new Set<number>(), d = await shot(await make({ layers: [field('col=-log(1.-vec3f(.499+.49*uv.y/1.78)); a=1.;')], post: [onebit()] })); for (let i = 0; i < d.length; i += 4) s.add(d[i]); assert.ok([...s].every(v => v < 3 || v > 252)); assert.ok(mean(d, 0, 0, W, 60)[0] > mean(d, 0, 260, W, H)[0] + 120)
  assert.throws(() => dither({ kind: 'nope' as any }), /bayer blue floyd atkinson/)
})
test('datamosh: a lost key frame keeps the old colours, the next one brings the new; a still is the frame of the film', async () => {
  const red = draw(90, 160, (x, y) => [200 + 40 * Math.sin(x * .7), 20, 20]), tex = draw(180, 320, (x, y) => [30, 60 + 50 * Math.sin(x * .31) * Math.cos(y * .23), 200 + 50 * Math.sin(x * .17 + y * .29)])
  const def = { layers: [picture(mediaFrom(red), { when: [0, 1] }), picture(mediaFrom(tex), { when: [1, 4], size: (f: any) => 3.6 + f.t * .3 })], post: [mosh({ cuts: [1], keys: [2], residual: 0 })] }
  const r = await make(def), before = mean(await shot(r, .9)), lost = await shot(r, 1.6), healed = mean(await shot(r, 2.2)); assert.ok(before[0] > 150 && mean(lost)[0] > 150 && mean(lost)[2] < 60, `${mean(lost)}`); assert.ok(healed[2] > 150 && healed[0] < 60, `${healed}`)
  const p = await make(def); let film = new Uint8Array(); for (let i = 0; i <= 48; i++) { await p.frame(i / 30); if (i === 48) film = Uint8Array.from(await grab(p)) } let off = 0; for (let i = 0; i < film.length; i++) off = Math.max(off, Math.abs(film[i] - lost[i])); assert.ok(off <= 2, `still and film differ by ${off}`)
})
test('bokashi: pigment multiplies, full at the start and gone at the end', async () => {
  const d = await shot(await make({ layers: [flat('.8')], post: [bokashi({ color: [.2, .4, .8], from: [0, 1.78], to: [0, 0], grain: 0, rough: 0 })] })), top = mean(d, 0, 0, W, 6), low = mean(d, 0, 200, W, H)
  ;[.16, .32, .64].forEach((v, i) => assert.ok(Math.abs(top[i] / 255 - v) < .02, `${top}`)); low.forEach(v => assert.ok(Math.abs(v / 255 - .8) < .01, `${low}`)); const y = [20, 60, 100, 140].map(k => mean(d, 0, k, W, k + 4)[0]); assert.ok(y.every((v, i) => !i || v > y[i - 1]), `${y}`)
})
test('woodblock: paper first, then its own inks', async () => {
  const m = draw(60, 100, (x, y) => (y < 50 ? [30, 60, 120] : [210, 160, 90])), inks = inksOf(mediaFrom(m), 2); assert.ok(Math.abs(inks[0][2] - 120 / 255) < .02 && Math.abs(inks[1][0] - 210 / 255) < .02, `${inks}`)
  const o = { inks, paper: [.9, .9, .9] as [number, number, number], fade: 0, grain: 0, slip: 0, line: 0 }, at = async (blocks: number) => shot(await make({ layers: [picture(mediaFrom(m))], post: [woodblock({ ...o, blocks })] }))
  const none = mean(await at(0)), one = await at(1), all = await at(3); none.forEach(v => assert.ok(Math.abs(v / 255 - .9) < .02, `${none}`)); assert.ok(Math.abs(mean(one, 20, 20, 160, 120)[0] / 255 - .9) < .02 && Math.abs(mean(one, 20, 200, 160, 300)[0] - 210) < 6); assert.ok(Math.abs(mean(all, 20, 20, 160, 120)[2] - 120) < 6)
  assert.throws(() => woodblock({ inks: [[0, 0, 0]] }), /2 to 12/)
})
test('blobs: where they are, how large, only the wanted ones', () => {
  const p = dots([[20, 30, 6], [70, 60, 10], [90, 90, 2]]), { list, labels } = findBlobs(p, { join: 0 }); assert.equal(list.length, 3); assert.ok(Math.abs(list[0].x - .705) < .01 && Math.abs(list[0].y - .605) < .01, JSON.stringify(list[0])); assert.equal(labels[60 * 100 + 70], 0); assert.equal(labels[30 * 100 + 20], 1); assert.equal(labels[0], -1)
  assert.equal(findBlobs(p, { min: .005 }).list.length, 2); assert.equal(findBlobs(p, { count: 1 }).list.length, 1); assert.equal(findBlobs(p, { within: [[0, 0], [.5, 0], [.5, .5], [0, .5]] }).list.length, 1); assert.equal(findBlobs(dots([[30, 30, 5], [42, 30, 5]]), { join: .05 }).list.length, 1); assert.equal(findBlobs(p, { by: 'motion' }).list.length, 0); assert.equal(findBlobs(p, { by: 'motion' }, dots([[20, 30, 6], [70, 60, 10]])).list.length, 1)
  assert.equal(findBlobs(p, { by: [1, 1, 1] }).list.length, 3); assert.throws(() => findBlobs(p, { by: 'smell' as any }), /light dark motion detail/)
})
test('blobs keep their number when they cross, and are forgotten when they leave', () => {
  const F = new Follower({ smooth: 0 }); let k = F.known; for (let i = 0; i <= 40; i++) k = F.step(findBlobs(dots([[10 + i * 2, 44, 4], [90 - i * 2, 56, 4]]), { join: 0 }).list, i / 30).slice()
  assert.equal(k.length, 2); const a = k.find(b => b.id === 1)!, b = k.find(b => b.id === 2)!; assert.ok(Math.abs(a.x - b.x) > .7 && Math.sign(a.vx) !== Math.sign(b.vx) && (a.y < .5 ? a.vx > 0 : a.vx < 0), JSON.stringify([a, b].map(q => [q.x, q.y, q.vx]))); assert.ok(a.path.length > 20)
  for (let i = 41; i < 52; i++) F.step([], i / 30); assert.equal(F.known.length, 0)
})
test('blobs of a scene: found in the finished picture, in design px and stage units; the same in a still and in the film', async () => {
  const seen: any[] = [], def = { layers: [field('let p=vec2f(-.5+T*.4,.6); col=vec3f(8.)*step(length(uv-p),.12)+vec3f(8.)*step(length(uv-vec2f(.2,-.7)),.2); a=1.;')], blobs: { smooth: 0, inside: [paint('col=vec3f(0.,1.,0.);', { space: 'display' })] }, hud: (_: any, f: any) => { seen.push(f.blobs) } }
  const r = await make(def), d = await shot(r, 1.2), B = seen.at(-1); assert.equal(B.length, 2); const m = B[1]; assert.ok(Math.abs(m.at[0] + .02) < .02 && Math.abs(m.at[1] - .6) < .02, `${m.at}`); assert.ok(Math.abs(m.x - 540 * .98) < 12 && Math.abs(m.vx - .4 * 540) < 40, `${m.x} ${m.vx}`); assert.ok(m.trail.length > 10)
  const px = (x: number, y: number) => { const i = (Math.round(H / 2 - y * W / 2) * W + Math.round(W / 2 + x * W / 2)) * 4; return [d[i], d[i + 1], d[i + 2]] }; assert.ok(px(.2, -.7)[1] > 200 && px(.2, -.7)[0] < 40, `${px(.2, -.7)}`); assert.ok(Math.max(...px(-.8, 1.4)) < 20)
  const p = await make(def); for (let i = 0; i <= 36; i++) await p.frame(i / 30); const F = seen.at(-1); assert.deepEqual(F.map((b: any) => [Math.round(b.x), Math.round(b.y)]), B.map((b: any) => [Math.round(b.x), Math.round(b.y)]))
  const s = await blobsOf(mediaFrom(dots([[50, 50, 10]])), {}), f = await r.still(0), [b] = s.on(f, { fit: 'contain' }); assert.ok(Math.abs(b.at[0]) < .02 && Math.abs(b.at[1]) < .02 && Math.abs(b.w - 216) < 20, JSON.stringify(b))
})
test('formulas: boxes are measured, ink is on the paper, curves go where they must', async () => {
  let w: any[] = []; const r = await make({ layers: [], hud: (h: any) => { w = [h.math('x', 100, 300, { size: 80 }), h.math('\\frac{x+1}{\\sqrt{y}} = \\live{0.50}', 100, 600, { size: 80 }), h.math('\\ddot x', 100, 900, { size: 80 })]; h.plot(100, 1200, 800, 400, (x: number) => x * x, { x: [0, 1], y: [0, 1], at: .5 }) } }), d = await shot(r)
  assert.ok(w[0].w > 20 && w[1].w > w[0].w * 4 && w[1].h > w[0].h, JSON.stringify(w)); assert.ok(mean(d, 16, 85, 90, 115)[0] > 8); assert.ok(mean(d, 16, 200, 150, 268)[0] > 4)
})

const disc = (w: number, h: number, r: number) => { const m = mediaFrom(draw(w, h, () => [60, 120, 180])); m.cut = draw(w, h, (x, y) => (Math.hypot(x - w / 2, y - h / 2) < r ? [255, 255, 255] : [0, 0, 0])); return m }
test('flashlight: the figure burns white and lights what is near, through it another layer; off it changes nothing', async () => {
  const m = disc(90, 160, 16), L = (power: number, more = {}) => ({ layers: [picture(m), picture(m, { cut: true, name: 'who', hidden: true }), { ...flat('0.1,0.6,0.1'), name: 'in', hidden: true }], post: [flashlight({ by: 'who', power, color: [1, .6, .2], radius: 200, ...more })] })
  const off = await shot(await make(L(0))), plain = await shot(await make({ layers: [picture(m)] })); let d = 0; for (let i = 0; i < off.length; i++) d = Math.max(d, Math.abs(off[i] - plain[i])); assert.ok(d <= 1, `off ${d}`)
  const on = await shot(await make(L(1))), mid = mean(on, 84, 154, 96, 166), near = mean(on, 86, 112, 94, 120), far = mean(on, 0, 0, 20, 20); mid.forEach(v => assert.ok(v > 235, `core ${mid}`)); assert.ok(near[0] > far[0] + 25 && near[0] - far[0] > near[2] - far[2], `near ${near} far ${far}`); assert.ok(far[1] < mean(off, 0, 0, 20, 20)[1] * .7)
  const door = mean(await shot(await make(L(1, { inside: 'in', open: 1, rim: 0 }))), 84, 154, 96, 166); [.1, .6, .1].forEach((v, i) => assert.ok(Math.abs(door[i] / 255 - v) < .03, `door ${door}`))
  assert.throws(() => flashlight({} as any), /name of the layer/); await assert.rejects(async () => shot(await make({ layers: [{ ...flat('.5'), hidden: true }] })), /needs a name/)
})
test('phosphor: one colour, dark gaps between the lines, brightness lifts the line', async () => {
  const o = { size: 60, beam: .6, noise: 0, glow: 0, contrast: 0, local: 0, levels: [0, 1] as [number, number] }, col = (d: Uint8Array, x: number) => Array.from({ length: H }, (_, y) => d[(y * W + x) * 4 + 2]), peak = (c: number[]) => { const y = c.slice(150, 170).indexOf(Math.max(...c.slice(150, 170))); return y + 150 }
  const a = await shot(await make({ layers: [flat('.9')], post: [phosphor({ ...o, wave: 0 })] })), b = await shot(await make({ layers: [flat('.9')], post: [phosphor({ ...o, wave: .4 })] })), ca = col(a, 90); assert.ok(Math.max(...ca) > 120 && Math.min(...ca) < 25, `${Math.max(...ca)} ${Math.min(...ca)}`); assert.equal((peak(ca) - peak(col(b, 90)) + 10) % 10, 4)
  const blue = mean(a); assert.ok(blue[2] > blue[1] && blue[1] > blue[0], `${blue}`); const v = await shot(await make({ layers: [flat('.9')], post: [phosphor({ ...o, wave: 0, vertical: true })] })), row = Array.from({ length: W }, (_, x) => v[(160 * W + x) * 4 + 2]); assert.ok(Math.max(...row) > 120 && Math.min(...row) < 25)
  assert.throws(() => phosphor({ color: 'plaid' }), /blue cyan green/)
})
