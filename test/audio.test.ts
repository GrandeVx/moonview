import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildAudio, describe, figure, scope, featIndex, Fft, rfft, STRIDE, FEAT_RATE, type AudioTrack } from '../src/core/audio/index.ts'

const file = (tr: AudioTrack) => ({ decodeAudio: async () => ({ sr: tr.sr, L: tr.L, R: tr.R }) })
const feat = (tr: AudioTrack, k: string, t: number) => tr.feats[Math.round(t * FEAT_RATE) * STRIDE + featIndex(k)]
const finite = (x: Float32Array) => x.every(Number.isFinite)

test('complex and real FFT match the DFT, inverse returns the input', () => {
  const n = 64, x = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 1.7) + 0.3 * Math.cos(i * i)), y = x.map((_, i) => Math.cos(i * 0.9))
  const re = x.slice(), im = y.slice(), F = new Fft(n), r = rfft(x); F.run(re, im)
  for (let k = 0; k < n; k++) {
    let a = 0, b = 0, c = 0, d = 0
    for (let i = 0; i < n; i++) { const w = (-2 * Math.PI * k * i) / n, C = Math.cos(w), S = Math.sin(w); a += x[i] * C - y[i] * S; b += x[i] * S + y[i] * C; c += x[i] * C; d += x[i] * S }
    assert.ok(Math.abs(re[k] - a) < 1e-9 && Math.abs(im[k] - b) < 1e-9)
    if (k <= n / 2) assert.ok(Math.abs(r.re[k] - c) < 1e-9 && Math.abs(r.im[k] - d) < 1e-9)
  }
  F.inverse(re, im); x.forEach((v, i) => assert.ok(Math.abs(v - re[i]) < 1e-12 && Math.abs(y[i] - im[i]) < 1e-12))
})

const everything = (a: any) => {
  a.bpm = 100; a.root = 80; a.reverb({ decay: 3 }); a.delay({ time: 0.3 }); a.duck(0.6)
  a.kick(0); a.kick(2, 0.8); a.hit(0.5, 5, 40, { dly: 0.4 }); a.noise(0.7, 0.3); a.click(1); a.tick(1.1); a.sub(0.2, 2); a.rumble(0, 4); a.drone(); a.pad(); a.shimmer(); a.rain({ drops: true }); a.whoosh({ at: 1, angle: [0, 90] }); a.riser({ at: 1, dur: 1 })
  a.pluck({ at: 0.4 }); a.fm({ at: 0.6, dur: 1, f: (t: number) => 100 + t * 10 }); a.chord({ ratios: [3, 4], stagger: 0.2 }); a.tone({ vib: 0.3, glide: [[1, 200]], harm: [1, 0.2] }); a.shape([[0, 1], [1, -1], [-1, -1]], { to: (u: number) => [Math.cos(u * 6.2832), Math.sin(u * 6.2832)] }); a.fn((t: number) => [Math.sin(t * 900), 0], { at: 3, dur: 0.5 })
  a.mark('cut', 1.5); a.mute(2.5, 0.4); a.stop(3.6, 0.3); a.gain((t: number) => 1 - t / 8)
}
test('every voice together: deterministic, finite, within the ceiling, features in range', async () => {
  const a = await buildAudio(everything, 4), b = await buildAudio(everything, 4)
  assert.deepEqual(a.L, b.L); assert.deepEqual(a.R, b.R); assert.deepEqual(a.feats, b.feats); assert.deepEqual(a.events, b.events)
  assert.ok(finite(a.L) && finite(a.R) && finite(a.feats))
  let m = 0; for (let i = 0; i < a.L.length; i++) m = Math.max(m, Math.hypot(a.L[i], a.R[i])); assert.ok(m <= 0.9001 && m > 0.8, `peak ${m}`)
  for (let i = 0; i < a.feats.length; i++) assert.ok(a.feats[i] <= 1 && a.feats[i] >= (i % STRIDE === featIndex('pan') ? -1 : 0))
  for (let i = Math.round(2.5 * 48000); i < 2.9 * 48000; i++) assert.ok(a.L[i] === 0 && a.R[i] === 0)
  assert.equal(feat(a, 'rms', 2.7), 0); assert.equal(feat(a, 'low', 2.7), 0)
  assert.equal(a.feats.length, a.nFeat * STRIDE); assert.ok(a.events.every((e, i) => !i || e.t >= a.events[i - 1].t)); assert.ok(a.events.some(e => e.name === 'cut') && a.events.some(e => e.name === 'beat'))
})

test('1:2 counter-rotating closes into a trefoil, 3:4 into a 7-star, also across separate voices', async () => {
  const f = 100, P = 48000 / f
  for (const spec of [(a: any) => { a.reverb(false); a.chord({ base: f, ratios: [1, -2] }) }, (a: any) => { a.reverb(false); a.tone({ f, amp: 0.3 }); a.tone({ at: 0.737, f: 2 * f, s: -1, amp: 0.3 }) }]) {
    const t = await buildAudio(spec as any, 3), i0 = 72000, c = Math.cos((2 * Math.PI) / 3), s = Math.sin((2 * Math.PI) / 3)
    for (let i = i0; i < i0 + P; i++) {
      assert.ok(Math.hypot(t.L[i] - t.L[i + P], t.R[i] - t.R[i + P]) < 2e-3, 'closed') // same place one period later
      const x = t.L[i] * c - t.R[i] * s, y = t.L[i] * s + t.R[i] * c, j = i + P / 3 // a third of a turn = a third of a period
      assert.ok(Math.hypot(x - t.L[j], y - t.R[j]) < 4e-3, '3-fold')
    }
    assert.equal(figure(t, 1.6).fold, 3)
  }
  const g = figure(await buildAudio(a => { a.chord({ base: 110, ratios: [3, 4] }) }, 3), 1.5)
  assert.equal(g.fold, 7); assert.ok(Math.abs(g.base - 110) < 0.5)
})

test('features have no latency; silence is zero; pitch and pan are right', async () => {
  const t = await buildAudio(a => { a.reverb(false); a.tone({ at: 1, dur: 1, f: 220, attack: 0.002 }); a.noise(2.5, 0.2, 0.4, { pan: 1 }) }, 3)
  assert.equal(feat(t, 'rms', 0.5), 0); assert.ok(feat(t, 'rms', 1.05) > 0.5)
  let k = 0; for (let i = 0; i < 1.5 * FEAT_RATE; i++) if (t.feats[i * STRIDE + featIndex('flux')] > t.feats[k * STRIDE + featIndex('flux')]) k = i
  assert.ok(Math.abs(k / FEAT_RATE - 1) < 0.021, `onset at ${k / FEAT_RATE}`)
  assert.ok(Math.abs(30 * (2000 / 30) ** feat(t, 'pitch', 1.5) - 220) < 2); assert.ok(feat(t, 'pan', 2.6) > 0.9); assert.ok(feat(t, 'high', 2.6) > feat(t, 'high', 1.5))
  const s = await buildAudio(() => {}, 1); assert.ok(s.L.every(x => x === 0) && s.feats.every((x, i) => i % STRIDE === featIndex('phase') || x === 0))
  assert.equal((await buildAudio(undefined, 2)).silent, true)
})

test('files: kicks, hats, tempo recovered; trimmed, padded, scored on top', async () => {
  const src = await buildAudio(a => { a.every(0.5, 0.25, 9.9, t => a.kick(t)); a.every(0.5, 0.5, 9.9, t => a.tick(t, 0.5, { f: 9000 })); a.pad({ amp: 0.15 }) }, 10)
  const t = await buildAudio({ file: 'x' }, 10, file(src)), ks = t.events.filter(e => e.name === 'kick'), hs = t.events.filter(e => e.name === 'hat')
  assert.ok(Math.abs(t.bpm! - 120) < 1 || Math.abs(t.bpm! - 240) < 2, `bpm ${t.bpm}`)
  assert.equal(ks.length, 20); for (const [i, k] of ks.entries()) assert.ok(Math.abs(k.t - 0.25 - i * 0.5) < 0.012, `kick ${k.t}`)
  assert.ok([...Array(19).keys()].every(i => hs.some(h => Math.abs(h.t - 0.5 - i * 0.5) < 0.012)))
  const long = await buildAudio({ file: 'x', from: 8, gain: 0.5 }, 4, file(src)); assert.equal(long.L.length, 192000); assert.equal(long.L[150000], 0)
  let n = 0; const mix = await buildAudio({ file: 'x', add: a => { a.on('kick', t => { n++; a.hit(t, 6, 90, { as: 'spark' }) }) } }, 10, file(src))
  assert.equal(n, 20); assert.equal(mix.events.filter(e => e.name === 'spark').length, 20); assert.ok(finite(mix.L))
  await assert.rejects(buildAudio({ file: 'x', from: 50 }, 4, file(src)), /past the end/)
})

test('mistakes explain themselves', async () => {
  await assert.rejects(buildAudio(a => { (a as any).tone({ freq: 3 }) }, 1), /unknown option "freq".*Options/)
  await assert.rejects(buildAudio(a => { a.kick(NaN) }, 1), /a\.kick: at is NaN/)
  await assert.rejects(buildAudio(a => { a.tone({ f: ((f: any) => f.t * 2) as any }) }, 1), /plain seconds/)
})

test('describe and scope are readable', async () => {
  const t = await buildAudio(everything, 4), d = describe(t); assert.match(d.text, /100\.0 bpm/); assert.ok(d.silences.length >= 1); assert.ok(d.events.kick.count === 2); assert.ok(d.text.length < 4000); JSON.stringify(d)
  assert.equal(scope(t, 1).split('\n').length, 18)
})

test('20 s dense score renders and analyses quickly', async () => {
  const t0 = performance.now()
  await buildAudio(a => { a.bpm = 120; a.delay(); a.duck(); a.every(0.5, 0, 20, t => a.kick(t)); a.every(0.125, 0, 20, (t, i) => { a.tick(t); if (i % 3 === 0) a.hit(t, 3 + (i % 5), i * 51, { dly: 0.3 }) }); a.drone(); a.pad(); a.shimmer({ density: 60 }); a.rain({ density: 200 }); a.chord({ ratios: [3, 4, 7] }); a.rumble(0, 20); a.every(1, 0, 20, t => a.pluck({ at: t })) }, 20)
  const ms = performance.now() - t0; console.log(`dense 20 s: ${Math.round(ms)} ms`); assert.ok(ms < 4000, `${ms} ms`)
})
