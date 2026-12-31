// Two phasors turn against each other. The sound they make is the solid you see.
import { scene, points, forms, morph, warp, key, shots, bloom, smooth } from 'moonview'

// z = L + iR = sum a*exp(+-2 pi i f t)      p:q draws a star of p+q points
const PARTS = [
  { t: 0, base: 100, k: [1], name: 'I' },
  { t: 2, base: 100, k: [1, -2], name: 'I' },
  { t: 4, base: 80, k: [2, -3], name: 'bVI' },
  { t: 6, base: 400 / 3, k: [3, -4], name: 'IV' },
  { t: 7, base: 150, k: [4, -5], name: 'V' },
  { t: 8, base: 150, k: [5, -6], name: 'V' },
  { t: 9, base: 0, k: [], name: '0' },
  { t: 10, base: 100, k: [1, -2, 3, -4, 5, -6], name: 'I' },
  { t: 12, base: 80, k: [1, -2, 3, -4, 5, -6], name: 'bVI' },
  { t: 13, base: 75, k: [2, -3, 4, -6], name: 'V' },
  { t: 14, base: 100, k: [1, -2, 3, -4, 5, -6], name: 'I' },
  { t: 19.6, base: 0, k: [], name: '0' },
]
const FULL = [[5, 6], [9, 11]]               // no instruments, only the figure
const INK = [[5, 6], [9, 10]]                // ink on paper
const within = (list, t) => list.some(([a, b]) => t >= a - 1e-6 && t < b - 1e-6)
const push = f => 1 - 0.07 * f.hit('kick', 0.12)

const cam = shots(
  [0, { yaw: f => 1.2 - f.t * 0.16, pitch: 0.12, dist: f => (3 - f.t * 0.12) * push(f), target: [0, 0, -0.75] }],
  [2, { yaw: f => 0.05 + (f.t - 2) * 0.12, pitch: 0.05, dist: f => 1.5 * push(f) }],
  [3.5, { yaw: f => -1.2 + (f.t - 3.5) * 0.3, pitch: 0.25, dist: 2, target: [0, 0, -0.55] }],
  [4, { yaw: 1.5, roll: -1.5708, dist: f => 2.9 * push(f), target: [0, 0, -0.85] }],
  [5, { yaw: f => 0.12 + (f.t - 5) * 0.2, pitch: 0.12, dist: f => 1.4 * push(f) }],
  [6, { yaw: f => 0.6 - (f.t - 6) * 0.35, pitch: 0.3, dist: f => 1.9 * push(f), target: [0, 0, -0.3] }],
  [7, { yaw: -1.35, pitch: f => 0.1 + (f.t - 7) * 0.25, dist: f => 2.5 * push(f), target: [0, 0, -0.75] }],
  [8, { yaw: 0.02, pitch: 0.02, roll: f => (f.t - 8) * 0.3, dist: f => 2 - (f.t - 8) * 0.75 }],
  [9, { dist: 3 }],
  [10, { yaw: f => 1.3 - (f.t - 10) * 0.2, pitch: 0.18, roll: f => f.portrait ? -0.75 : 0, dist: f => 2.6 * push(f), target: [0, 0, -0.75] }],
  [11, { yaw: f => 0.1 + (f.t - 11) * 0.15, pitch: 0.12, dist: f => 1.6 * push(f), target: [0.2, 0, 0] }],
  [12, { yaw: -1.5, roll: -1.5708, dist: f => 2.9 * push(f), target: [0, 0, -0.66] }],
  [13, { yaw: f => -0.9 - (f.t - 13) * 0.2, pitch: 0.4, dist: f => 2.4 * push(f), target: [0, 0, -0.6] }],
  [14, { yaw: f => 0.5 - (f.t - 14) * 0.17, pitch: f => 0.1 + 0.06 * (f.t - 14), dist: f => (2.8 + 0.4 * smooth(16.5, 17.75, f.t)) * push(f) }],
)

export default scene({
  title: 'phasor',
  duration: 20, fps: 30, format: '9:16', seed: 7, shutter: 0.35,
  params: {
    amp: key([0, 1.05], [9, 1.05], [9.12, 0, 'outCubic'], [9.95, 0], [10, 1.05]),
    depth: key([0, 1.7], [9, 1.7], [9.12, 0, 'outCubic'], [9.95, 0], [10, 1.7]),
    win: key([0, 1.5], [2, 0.35, 'hold'], [3.5, 1.5, 'hold'], [5, 0.3, 'hold'], [6, 1.5, 'hold'],
      [8, 0.4, 'hold'], [10, 1.5, 'hold'], [11, 0.5, 'hold'], [12, 1.5, 'hold']),
    wring: key([0, 0], [6, 0], [7, 0.8], [9, 2.2], [10, 0], [14, 1.2]),
    bend: key([14.5, 0], [15.75, 1, 'inOut'], [16.5, 1], [17.75, 2, 'inOutCubic']),
    whole: key([19.25, 1], [19.7, 0, 'inExpo']),
  },
  camera: cam, cuts: cam.cuts,
  stage: f => within(FULL, f.t) ? [0, 0, 1, 1] : f.W > f.H ? [0, 0, 0.6, 1] : [0, 0, 1, 0.6],
  look: { exposure: f => within(INK, f.t) ? 1.9 : 1, invert: f => within(INK, f.t) ? 1 : 0, grain: 0.12, vignette: 0.1 },

  audio: a => {
    a.root = 100; a.bpm = 120
    a.reverb({ mix: 0.3, decay: 1.5, size: 0.8, lo: 160 })
    // unison: one phasor, a circle
    //@ 0
    a.tone({ at: 0, dur: 2, f: 100, amp: 0.62 })
    // octave: 1 + 2 = 3 petals
    //@ 2
    a.chord({ at: 2, dur: 2, ratios: [1, -2], amp: 0.75, spin: 0.12 })
    // fifth: 2 + 3 = 5 arms
    //@ 4
    a.chord({ at: 4, dur: 2, base: 80, ratios: [2, -3], amp: 0.75, spin: -0.1 })
    // fourth: 7
    //@ 6
    a.chord({ at: 6, dur: 1, base: 400 / 3, ratios: [3, -4], amp: 0.72 })
    // third: 9
    //@ 7
    a.chord({ at: 7, dur: 1, base: 150, ratios: [4, -5], amp: 0.7 })
    // minor third: 11
    //@ 8
    a.chord({ at: 8, dur: 1, base: 150, ratios: [5, -6], amp: 0.7 })
    a.riser({ at: 7.5, dur: 1.5, amp: 0.2, f0: 75, f1: 1200, ev: false })
    // nothing
    //@ 9
    a.mute(9, 0.98)
    // the harmonic series
    //@ 10
    a.chord({ at: 10, dur: 2, ratios: [1, -2, 3, -4, 5, -6], stagger: 0.25, amp: 0.95 })
    //@ 12
    a.chord({ at: 12, dur: 1, base: 80, ratios: [1, -2, 3, -4, 5, -6], amp: 0.95 })
    a.chord({ at: 13, dur: 1, base: 75, ratios: [2, -3, 4, -6], amp: 0.95 })
    // home
    //@ 14
    a.chord({ at: 14, dur: 5.4, ratios: [1, -2, 3, -4, 5, -6], amp: 0.8, release: 1.5, spin: 0.2 })
    a.sub(10, 2, 0.2, { f: 50, body: 0.4, ev: false }); a.sub(14, 5, 0.16, { f: 50, body: 0.4, ev: false })
    const thud = { decay: 0.13, sweep: 0.03, f1: 50, rev: 0 }
    for (const t of [0, 1, 2, 3.5, 4, 5, 6, 7, 7.75, 8, 8.5, 8.75]) a.kick(t, 0.9, thud)
    for (const t of [10, 11, 12, 13, 13.5, 14, 15, 16, 17]) a.kick(t, 0.95, thud)
    a.pattern('.x.x..xx', 0.125, 2, 8.5, t => a.tick(t, 0.16, { ev: false }))
    a.pattern('.x.x..xx', 0.125, 10.5, 18, t => a.tick(t, 0.13, { ev: false }))
    a.shimmer({ at: 14, dur: 5, amp: 0.1, f: 800, density: 14, ev: false })
    // strikes: pitch k, direction in degrees
    const HITS = [[0.5, 4, 90], [1.5, 6, 210], [1.75, 8, 330], [3, 4, 90], [3.25, 6, 210],
      [4.5, 4.8, 18], [4.75, 6.4, 90], [5.5, 6.4, 162], [6.5, 5.33, 45], [6.75, 8, 135],
      [7.25, 6, 225], [7.5, 9, 315], [8.25, 6, 60], [8.375, 7.5, 180], [8.625, 9, 300],
      [8.875, 12, 90], [11.5, 6, 90], [12.5, 4.8, 210], [12.75, 6.4, 330], [13.25, 6, 90],
      [13.75, 7.5, 210], [18, 4, 90]]
    for (const [t, k, an] of HITS) a.hit(t, k, an, { amp: 0.6, decay: 0.07, rev: 0.2 })
    for (const t of [1.5, 3.5, 5.5, 7.5, 8.5, 11, 12.5, 13.5]) a.noise(t, 0.16, 0.4, { env: 'hit', rev: 0.1 })
    const TUNE = [[14.5, 400], [15, 600], [15.5, 500], [16, 800], [16.5, 600], [17, 900], [17.5, 750], [18, 800]]
    for (const [t, f] of TUNE) a.pluck({ at: t, f, amp: 0.4, decay: 1.8 })
  },

  layers: [
    points(forms.dot({ r: 0.014 }), { name: 'head', gain: 0.01, when: [0, 14] }),
    points(forms.dot({ r: 0.014 }), { name: 'last', gain: 0.01, when: [19.6, 20] }),
    points(forms.audio({ window: 'P.win', amp: 'P.amp', depth: 'P.depth', spin: 'P.wring', fade: 1.1 }),
      { name: 'solid', track: true, gain: 1, when: [0, 14] }),
    // all of it, bent
    //@ 14.4
    points(warp(morph([
      forms.audio({ mode: 'stack', range: [0, 18], amp: 0.7 }),
      // one turn
      //@ 15
      forms.audio({ mode: 'ring', range: [0, 18], amp: 0.26 }),
      // three
      //@ 16.5
      forms.audio({ mode: 'knot', range: [0, 18], amp: 0.26 }),
    ], { k: 'P.bend', mode: 'lerp' }), 'pos*=P.whole;'),
      { name: 'track', track: true, gain: key([19.4, 1], [19.7, 0.02]), when: [14, 19.72] }),
  ],
  post: [bloom({ strength: f => within(INK, f.t) ? 0 : 0.2 })],

  hud: (h, f) => {
    const t = f.t, P = [...PARTS].reverse().find(p => t >= p.t), full = within(FULL, t)
    const K = P.t === 10 ? P.k.slice(0, 1 + Math.floor((t - 10) / 0.25 + 1e-6)) : P.k
    const ratio = K.map(Math.abs).join(':') || 'z = 0', hz = k => (Math.abs(k) * P.base).toFixed(0)
    const w = K.map(k => 1 / Math.sqrt(Math.abs(k))), sum = w.reduce((a, b) => a + b, 0)
    const cents = K.length === 2 ? `  ${(1200 * Math.log2(K[1] / -K[0])).toFixed(0)} cent` : ''
    const eq = K.length === 0 ? [] : K.length < 3
      ? [K.map(k => `${hz(k)} Hz`).join('  ') + cents, ...K.map((k, i) => `${i ? '  +' : 'z ='} exp(${k < 0 ? '-' : ''}2j*pi*${hz(k)}*t)`)]
      : ['z = sum a*exp(s*2j*pi*k*f*t)', `f = ${P.base} Hz`]
    // the machine itself, slowed down: one arm per partial, tip to tail, and the figure it traces
    const machine = (x, y, r) => {
      if (!K.length) return
      const u = t * 0.4, tip = v => K.reduce((q, k, i) => { const an = 2 * Math.PI * k * v; return [q[0] + Math.cos(an) * w[i] / sum * r, q[1] - Math.sin(an) * w[i] / sum * r] }, [x, y])
      const path = []; for (let i = 0; i <= 240; i++) path.push(...tip(u - i / 240))
      h.poly(path, 0.45)
      let q = [x, y]
      K.forEach((k, i) => {
        const l = w[i] / sum * r, c = []; for (let j = 0; j <= 48; j++) c.push(q[0] + Math.cos(j / 48 * 6.2832) * l, q[1] + Math.sin(j / 48 * 6.2832) * l)
        h.poly(c, 0.2); const an = 2 * Math.PI * k * u, n = [q[0] + Math.cos(an) * l, q[1] - Math.sin(an) * l]
        h.poly([...q, ...n], 1, 2); q = n
      })
      h.dot(...q, 8)
    }
    if (full) {
      const y = f.portrait ? h.H * 0.13 : 100
      if (!K.length) { const p = h.at([0, 0, 0]); if (t > 9.2) h.text('z = 0', p[0] + 26, p[1] + 8, { size: 24 }); return }
      h.equation(ratio, eq, 84, y, { size: 30 }); machine(h.W - 84 - 80, y + 56, 84)
      return
    }
    const NAMES = [[0, 'lampshade'], [1, 'squid'], [2, 'clover'], [3.5, 'rope'], [4, 'spinning top'], [6, 'sea star'], [7, 'pine cone'], [8, 'dandelion'], [11, 'dragonfly'], [12, 'chandelier'], [13, 'shell'], [14, 'totem'], [15.2, 'bracelet'], [17.1, 'pretzel'], [19.6, 'point']]
    const nm = NAMES.filter(q => t >= q[0]).pop(), since = t - nm[0]
    const sure = 0.99 - 0.5 * Math.exp(-since * 5) - 0.16 * f.hit('kick', 0.15) - 0.08 * f.feat('flux')
    const { pic } = h.instrument({
      title: ratio, sub: eq, gizmo: false, label: nm[1], markers: t < 14 || t > 19.7 ? undefined : false, conf: Math.max(0.21, sure),
      left: { curve: 'rms', label: '|z|' },
      timeline: { lanes: ['low', 'centroid', 'width'], sections: PARTS.map(p => [p.t, p.name]) },
      table: K.map(k => [`${k < 0 ? '-' : '+'}${Math.abs(k)}  ${hz(k)} Hz`, `${((((k * t * 0.4) % 1) + 1) % 1 * 360).toFixed(0)} deg`]),
    })
    if (t < 14) return machine(pic.x + pic.w - 84 - 62, pic.y + 182, 62)
    h.fade(smooth(15.3, 15.7, t) - smooth(16.6, 16.9, t), () => machine(...h.at([0, 0, 0]).slice(0, 2), 150))
    // where each interval lives on the bent track
    const knot = a => [Math.sin(a) + 2 * Math.sin(2 * a), Math.cos(a) - 2 * Math.cos(2 * a), -1.3 * Math.sin(3 * a)].map(v => v * 0.86 / 3)
    const tags = (k, at) => h.fade(k, () => PARTS.slice(0, -1).forEach((p, i) => {
      const [x, y] = h.at(at(((p.t * 0.6 + Math.min(18, PARTS[i + 1].t) * 0.4) / 18) * 2 * Math.PI))
      h.chip(p.k.length > 4 ? '1..6' : p.k.map(Math.abs).join(':') || '0', x - 20, y + 6, { size: 18 })
    }))
    tags(smooth(15.7, 15.9, t) - smooth(16.5, 16.6, t), a => [0.66 * Math.sin(a), 0.66 * Math.cos(a), 0])
    tags(smooth(17.8, 18, t) - smooth(19.2, 19.25, t), knot)
  },
})
