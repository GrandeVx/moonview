// A whole piece of music, standing up. Every sample is one dot of ink.
import { scene, points, forms, key, smooth } from 'moonview'

const END = 11, HALF = 1.3          // the music lasts END seconds and fills y = -HALF..HALF
const PARTS = [
  { t: 0, k: [1], f: 90 },
  { t: 1.5, k: [1, -2], f: 90 },
  { t: 3, k: [2, -3], f: 90 },
  { t: 4.5, k: [3, -4], f: 90 },
  { t: 6, k: [], f: 0 },
  { t: 6.75, k: [1, -2, 3, -4, 5], f: 90 },
]
const height = t => HALF * (1 - 2 * t / END)

const far = key([0, 1.95], [2.5, 2.05, 'inOut'], [10.5, 3.15, 'inOut'])
const ink = key([0, 0.5], [2, 0.85], [6, 1.6], [12, 1.9])

export default scene({
  title: 'solid',
  duration: 12, fps: 30, format: '9:16', seed: 3, shutter: 0.3,
  params: { turn: key([0, 0.5], [12, -0.75, 'inOut']) },
  camera: {
    yaw: f => f.P.turn, pitch: 0.16,
    target: [0, key([0, 1.1], [2.5, 0.85, 'inOut'], [10.5, 0.1, 'inOut']), 0],
    dist: f => far(f) * (f.portrait ? 1 : 1.5),
  },
  look: { invert: 1, exposure: f => ink(f) * (f.portrait ? 1 : 0.55), grain: 0.06, vignette: 0 },
  audio: a => {
    a.root = 90; a.bpm = 80; a.reverb({ mix: 0.25, decay: 1.4, lo: 160 }); a.master({ peak: 0.74 })
    a.tone({ at: 0, dur: 1.5, f: 90, amp: 0.55 })
    a.chord({ at: 1.5, dur: 1.5, ratios: [1, -2], amp: 0.7, spin: 0.15 })
    a.chord({ at: 3, dur: 1.5, ratios: [2, -3], amp: 0.7, spin: -0.12 })
    a.chord({ at: 4.5, dur: 1.5, ratios: [3, -4], amp: 0.75, spin: 0.1 })
    a.mute(6, 0.74)
    a.chord({ at: 6.75, dur: 4.25, ratios: [1, -2, 3, -4, 5], stagger: 0.375, amp: 0.95, release: 2, spin: 0.08 })
    const thud = { decay: 0.11, f1: 45, rev: 0 }
    for (const t of [0, 1.5, 3, 4.5, 5.25, 5.625, 6.75, 8.25, 9]) a.kick(t, 0.95, thud)
    for (const [t, k, an] of [[0.75, 4, 90], [2.25, 6, 210], [2.625, 5, 330], [3.75, 8, 90], [4.125, 6, 210], [4.875, 8, 0], [5.8, 12, 180]])
      a.hit(t, k, an, { amp: 0.6, decay: 0.07, rev: 0.2 })
    a.pattern('.x.xx.xx', 0.1875, 1.5, 6, t => a.tick(t, 0.16))
    a.pattern('.x.x..xx', 0.1875, 7.5, 9.75, t => a.tick(t, 0.13))
    for (const [t, k] of [[7.5, 4], [7.875, 6], [8.625, 5], [9.375, 8], [9.75, 6], [10.125, 4]]) a.pluck({ at: t, f: 90 * k, amp: 0.35, decay: 1.5 })
  },
  layers: [
    points(forms.audio({ mode: 'stack', range: [0, END], amp: 0.65, r: HALF }), { name: 'solid', gain: 1 }),
  ],
  hud: (h, f) => {
    const t = Math.min(f.t, END), P = [...PARTS].reverse().find(p => t >= p.t), wide = !f.portrait
    const ks = P.t > 6 ? P.k.slice(0, 1 + Math.floor((t - P.t) / 0.375)) : P.k, hz = k => Math.abs(k) * P.f
    const eq = !ks.length ? '0' : ks.length < 3 ? ks.map((k, i) => `${i ? ' + ' : ''}exp(${k < 0 ? '-' : ''}2j*pi*${hz(k)}*t)`).join('') : 'sum a*exp(s*2j*pi*k*90*t)'
    h.equation('z = L + iR', `z = ${eq}`, 84, wide ? 100 : 190)
    const x0 = wide ? h.W / 2 - 560 : 84, x1 = wide ? h.W / 2 + 520 : h.W - 84, at = s => h.at([0, height(s), 0])[1]
    // left: what is turning in each layer, and the figure it draws
    PARTS.forEach((p, i) => {
      const end = PARTS[i + 1]?.t ?? END; if (t < p.t + 0.12) return
      const y = at((p.t + Math.min(t, end)) / 2), R = 26, w = p.k.map(k => Math.abs(k) ** -0.5), sum = w.reduce((a, b) => a + b, 0) || 1, path = []
      h.fade(smooth(p.t + 0.12, p.t + 0.4, f.t), () => {
        for (let j = 0; j <= 240; j++) { const q = p.k.reduce((v, k, n) => [v[0] + w[n] / sum * Math.cos(k * j / 240 * 6.28319), v[1] - w[n] / sum * Math.sin(k * j / 240 * 6.28319)], [0, 0]); path.push(x0 + R + q[0] * R, y + q[1] * R) }
        if (p.k.length) h.poly(path, 1, 1.4); else h.dot(x0 + R, y, 6)
        h.text(p.k.map(Math.abs).join(':') || '0', x0 + R * 2 + 16, y - 2, { size: 24, halo: 1 })
        const sub = p.k.length === 2 ? `${Math.abs(p.k[0]) + Math.abs(p.k[1])} points` : p.k.length ? `${p.f} Hz` : 'silence'
        h.text(sub, x0 + R * 2 + 16, y + 22, { size: 17, alpha: 0.56, halo: 1 })
      })
    })
    const tip = h.at([0, height(t), 0]); h.dot(tip[0], tip[1], 9)
    // right: time runs down
    for (let s = 0; s <= t + 1e-6; s++) { const y = at(s); h.hair(x1 - 14, y, x1, y, 1); h.text(`${s} s`, x1 - 24, y + 6, { size: 18, align: 'right', alpha: 0.56, halo: 1 }) }
    h.hair(x1, at(0), x1, at(t), 0.3)
    h.dot(x1, at(t), 8)
  },
})
