import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { nodeHost, ROOT } from '../src/node/host.ts'
import { open, Reader, stats, renderVideo, makeRenderer } from '../src/node/render.ts'
import { scene, points, forms, form, warp, field, particles, bloom, feedback, group, key, morph, diffusion, sequence } from '../src/core/index.ts'

const home = (process.env.MOON_HOME = mkdtempSync(path.join(os.tmpdir(), 'moon-engine-'))); after(() => rmSync(home, { recursive: true, force: true }))
const make = async (def: any, W = 180, H = 320) => makeRenderer(await nodeHost(), def, { W, H, quality: 0.1 })
const shot = async (r: any, t: number) => { await r.still(t); return new Reader(r).grab() }
const film = () => scene({
  duration: 2, params: { k: key([0, 0], [2, 1]) },
  layers: [points(morph([forms.trefoil(), forms.sphere()], { k: 'P.k' }), { name: 'a', track: true }), group([particles({ n: 2000, init: 'pos=.3*gauss3(u); vel=vec3f(0.,1.,0.); life=1.;', step: 'w=1.-k;' })], { post: [feedback()] })],
  post: [bloom()],
})
test('any instant is reproducible, whatever was rendered before', async () => {
  const a = await make(film()), first = await shot(a, 1.2)
  await shot(a, 1.8); await shot(a, 0.3)
  assert.ok(first.equals(await shot(a, 1.2)), 'going back gives the same picture')
  assert.ok(first.equals(await shot(await make(film()), 1.2)), 'a fresh engine gives the same picture')
  assert.ok(stats(first, 180, 320).mean > 0.005)
})
test('brightness does not depend on samples or resolution', async () => {
  const ball = () => scene({ duration: 1, layers: [points(form('pos=.7*inBall(u.xyz);', { n: 4e6 }), { gain: 0.5 })] })
  const m = async (W: number, H: number, quality: number) => { const r = await makeRenderer(await nodeHost(), ball(), { W, H, quality }); return stats(await shot(r, 0), W, H).mean }
  const ref = await m(360, 640, 1)
  for (const x of [await m(360, 640, 0.25), await m(180, 320, 1), await m(720, 1280, 1)]) assert.ok(Math.abs(x / ref - 1) < 0.05, `${x} vs ${ref}`)
})
test('shader mistakes point at the user\'s line', async () => {
  await assert.rejects(make(scene({ duration: 1, layers: [points(warp(forms.dot(), 'let a = 1.;\nw = oops;'), { name: 'dot' })] })), /dot\.\w+:2:.*oops/s)
  await assert.rejects(make(scene({ duration: 1, layers: [field('col = vec2f(1.);', { name: 'sky' })] })), /sky:1/)
})
test('a solved diffusion is remembered: same picture, no matter the size, a new one when the form changes', async () => {
  const kept = new Map<string, ArrayBuffer>(); let hits = 0
  const host = { ...(await nodeHost()), cache: { get: async (k: string) => { const b = kept.get(k) ?? null; if (b) hits++; return b }, put: (k: string, b: ArrayBuffer) => { kept.set(k, b) } } }
  const film = (r = 1) => scene({ duration: 1, params: { k: 0.7 }, layers: [points(diffusion([forms.trefoil(), warp(forms.polyline([[-r, 0, 0], [r, 0, 0], [0, r, 0]]), 'pos.y+=.1;')], { n: 4096, keys: 8, anchors: 256 }))] })
  const at = async (def: any, W = 180, H = 320) => shot(await makeRenderer(host, def, { W, H, quality: 0.1 }), 0.5)
  const first = await at(film()); assert.equal(kept.size, 2); assert.equal(hits, 0); assert.ok(stats(first, 180, 320).mean > 0.005)
  assert.ok(first.equals(await at(film()))); assert.equal(hits, 2); await at(film(), 320, 180); assert.equal(kept.size, 2); await at(film(0.5)); assert.equal(kept.size, 3)
})
test('a film: shots, transitions, their sound under one track', async () => {
  const s = (f: any, hz: number) => scene({ duration: 2, layers: [points(f)], audio: a => { a.tone({ at: 0, dur: 2, f: hz, amp: .3 }) } }), shots = [{ scene: s(forms.sphere(), 200) }, { scene: s(forms.trefoil(), 300), from: .5, trans: { kind: 'light', dur: .5 } }]
  const r = await make(sequence(shots, { keep: .5, audio: a => { a.kick(1, .8, { as: 'hit' }) } })); assert.equal(r.duration, 3); assert.ok(r.audio.events.some(e => e.name === 'hit') && r.audio.events.some(e => e.name === 'tone'))
  const one = await shot(r, 1.7); await shot(r, 0.2); assert.ok(one.equals(await shot(r, 1.7)))
})
test('a lost GPU does not lose the film', async () => {
  const r = await open(path.join(ROOT, 'docs/template.js'), { scale: 0.1, quality: 0.05 }), out = path.join(ROOT, 'out/_test.mp4')
  const { lost } = await import('../src/node/host.ts'); let hit = false
  const res = await renderVideo(r, { out, to: 1, onProgress: d => { if (d === 15 && !hit) { hit = true; lost.add(r.device); r.device.destroy() } } })
  rmSync(out); assert.equal(res.frames, 30); assert.ok(hit)
})
for (const f of readdirSync(path.join(ROOT, 'scenes')).filter(f => /^[^_].*\.js$/.test(f)))
  test(`gallery: ${f}`, async () => { const r = await open(path.join(ROOT, 'scenes', f), { scale: 0.15, quality: 0.05 }); const s = stats(await shot(r, r.duration * 0.45), r.W, r.H); assert.ok(s.black < 0.999 && s.white < 0.999, JSON.stringify(s)); r.dispose() })
