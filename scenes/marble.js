// marble and skin: the light of old stone found again on faces of today
import { scene, media, pictures, points, forms, morph, placeOf, insets, palette, stretch, warp, translate, key, smooth } from 'moonview'

const [stone, eye, curly, david, ...rest] = await Promise.all(['david-eye', 'eye', 'curly', 'david-face', 'oldman', 'prophet',
  'whitebeard', 'philosopher', 'longhair', 'roman', 'barman', 'noble', 'friend', 'apollo'].map(n => media(`${n}.jpg`)))
const bust = await media('apollo-bust.ply')
const names = [['Jeremy Bishop', 'David, 1501–1504'], ['George Desipris', 'Head of a Prophet, c. 1300–1325'], ['Shamim Nakhai', 'A Philosopher, 1662'],
  ['Seth Doyle', 'Head of a Bearded Man, c. 125'], ['Tanja Heffner', 'Head of a Noble or Official, 175–200'], ['Ishan @seefromthesky', 'Head of Apollo, 1–200']]

const PAIRS = 13.2, STEP = 1.2, LIGHT = PAIRS + STEP * 5, SCAN = LIGHT + 7.2, END = SCAN + 6

// ---- where every picture lies: by the iris, then by the eyes ----
//@ 0
const at = [-.22, .2], size = .78, eyes = { pin: 'eyes', at, size, bw: 1, contrast: 1.12 }
const iris = m => ['irisL', 'irisR'].map(k => m.marks.points[k])
const place = [[.7, [0, .25]], [.64, [0, .45]], [.6, [0, .28]], [.72, [0, .2]], [1.42, [0, .64]]]
const shots = [
  { src: stone, pin: iris(stone), at: [0, .2], size: key([0, .53], [2.6, .6, 'inOut'], [4.2, 1.3, 'inCubic']), bw: 1, contrast: 1.5, levels: [.12, .82] },
  { src: eye, trans: 'iris', soft: .5, pin: iris(eye), at: [0, .15], size: key([2.6, 1.28], [5.9, 1.42, 'inOut'], [7.1, 12, 'inQuint']),
    bw: key([4.6, 1], [4.75, 0], [5.9, 0], [6.5, 1]), filter: 'green', contrast: 1.25 },
  { ...eyes, src: curly, trans: 'iris', soft: .3, pin: 'eyeL',                 // out of the pupil, and the eye stays under it
    at: f => { const k = smooth(7, 9.2, f.t); return [k * (at[0] - size / 2), .15 + k * (at[1] - .15)] }, size: f => size * key([6.9, 7], [9.4, 1, 'outQuint'])(f) },
  { ...eyes, src: david, trans: 'wipe', soft: 0, dir: Math.PI, like: curly },
  ...rest.map((src, i) => { const [size, at] = place[i >> 1]; return { ...eyes, src, size, at, trans: 'wipe', soft: 0, dir: i % 4 === 1 ? 0 : Math.PI, like: i % 2 ? rest[i - 1] : undefined, filter: i % 2 ? 'red' : 'none' } }),
]
// the edge runs to the middle, waits, and finishes the crossing
//@ 10.6
const half = (t, a, b) => .5 * smooth(a, a + .3, t) + .03 * smooth(a + .3, b - .25, t) + .47 * smooth(b - .25, b, t)
const turn = t => Math.min(4, Math.floor((t - PAIRS) / STEP)), edge = n => PAIRS + n * STEP
const which = f => {
  const t = f.t; if (t < 7) return smooth(2.7, 4.2, t) + smooth(6.86, 7.04, t)
  return t < PAIRS ? 2 + half(t, 10.6, 12.9) : 4 + turn(t) * 2 + half(t, edge(turn(t)) + .1, edge(turn(t)) + STEP - .06)
}

// ---- then light itself moves: each speck of David has its own place on the face, and in the next stone ----
//@ 19.2
const lay = { pin: 'eyes', size, bw: 1, res: 760, relief: 'P.deep' }
const statue = translate(forms.mesh(bust, { up: 'z', light: [.95, .5, .12], ambient: .015, size: 1.9 }), [.86, -.5, 0])
const flow = morph([forms.photo(david, { ...lay, at: [-.05, .25], size: .66, levels: [.05, 1], cut: true }), forms.photo(curly, { ...lay, at }), statue], { k: 'P.m', mode: 'lerp', stagger: 0 })

export default scene({
  title: 'marble', duration: END, fps: 30, format: '9:16',
  params: {
    m: key([LIGHT + .9, 0], [LIGHT + 3.3, 1, 'inOutCubic'], [SCAN - 1.7, 1], [SCAN + .3, 2, 'inOutCubic']),
    deep: key([LIGHT, .5], [LIGHT + 2, .8]),
    dust: f => smooth(SCAN - 2.4, SCAN - .9, f.t) * (1 - smooth(SCAN - .9, SCAN + .4, f.t)),
  },
  camera: { dist: 3, yaw: key([LIGHT, -.16], [LIGHT + 1.6, .1, 'inOut'], [LIGHT + 3.3, 0, 'inOut'], [LIGHT + 4.7, .38, 'inOut'], [SCAN - 1, -.3, 'inOut'], [SCAN + .3, -.6, 'inOut'], [END, 1.45, 'linear']), pitch: key([SCAN, 0], [END, .08]) },
  look: { grain: .16, vignette: .2 },
  cuts: [...Array(6).keys()].map(edge),
  layers: [
    pictures(shots, { k: which, name: 'faces', when: [0, LIGHT], fade: [.5, 0] }),
    points(warp(flow, 'pos += P.dust*.45*curl(pos*1.7+vec3f(0.,T*.15,0.));'), { name: 'light', n: 8e6, when: [LIGHT, SCAN + .8], fade: [0, .4] }),
    points(statue, { name: 'stone', n: 9e6, gain: 1.7, solid: true, when: [SCAN + .4, END], fade: [.4, 0] }),
  ],
  post: [
    palette({ ramp: 'blueprint', mix: f => +(f.t > SCAN + 2 && f.t < SCAN + 2.6) }), palette({ ramp: 'spectral', cycle: 1.5, mix: f => +(f.t > SCAN + 2.6 && f.t < SCAN + 3.2) }),
    insets([[.1, .5, .62, -.35, 0], [-.28, .45, -.62, 1.2, .2], [-.42, -.36, .62, 1.2, .4]].map(([x, y, X, Y, d]) => ({ from: [x, y], to: [X, Y], size: [330, 330], zoom: 1.9, invert: 1, fringe: 7, on: f => +(f.t > SCAN + 1.2 + d && f.t < SCAN + 2) }))),
    stretch({ at: key([END - 1.8, 1.05], [END - .7, -.12, 'inOutCubic']), mix: f => +(f.t > END - 1.8) }),
  ],
  hud(h, f) {
    const t = f.t, m = 54, y = h.H - 150, pair = t < PAIRS ? 0 : turn(t) + 1
    if (t > 8.5 && t < 10.75) {                                              // what the engine sees
      const on = placeOf(curly, shots[2], f), k = smooth(8.5, 8.9, t) - smooth(10.55, 10.75, t); if (on.box) h.fade(k, () => h.box([on.box.x, on.box.y, on.box.x + on.box.w, on.box.y + on.box.h], { label: 'face', conf: .93, corners: true }))
      h.net(on.spots.slice(0, Math.round(60 * smooth(8.8, 10, t))), { labels: 'id', every: 3, alpha: .9 * k, near: 190, links: 2 })
    }
    if (t > 8.9 && t < LIGHT) {
      const [who, what] = names[pair], a = pair ? edge(pair - 1) + .1 : 10.6, b = pair ? edge(pair - 1) + STEP - .06 : 12.9, left = pair % 2 === 1
      const p = 1 - smooth(b - .2, b, t), s = smooth(a + .05, a + .3, t); h.fade(p, () => h.text(`photo ${who}`, left ? h.W - m : m, y, { size: 26, align: left ? 'right' : 'left', halo: .9 })); h.fade(s, () => h.text(what, left ? m : h.W - m, y + 38, { size: 26, align: left ? 'left' : 'right', halo: .9 }))
    }
    if (t > SCAN + .8) h.fade(smooth(SCAN + .8, SCAN + 1.2, t), () => { h.text('Apollo Belvedere, 3D scan', m, y, { size: 26 }); h.text('David photographed by Jörg Bittner Unna, CC BY 3.0', m, y + 38, { size: 26, alpha: .56 }) })
  },
  audio: a => {
    a.reverb({ mix: .55, decay: 5, size: 1.5, damp: .55 })
    const beat = (t, k = 1) => { a.kick(t, .5 * k, { f0: 70, f1: 38, decay: .22, punch: .05 }); a.kick(t + .24, .3 * k, { f0: 60, f1: 36, decay: .2, punch: .03 }) }
    for (const t of [.5, 1.75, 3, 4.6, 5.5, 6.2]) beat(t, t === 4.6 ? 1.5 : 1)                                  // a heart: is it in the stone?
    a.drone({ base: 36.7, ratios: [1, 2, 3], at: .1, dur: PAIRS - .1, attack: 2.5, release: .1, amp: key([0, .1], [6, .2], [9, .12], [13, .24]), spin: .04, rev: .4 }); a.pad({ base: 110, ratios: [1, -1.335, 2], at: 7, dur: 6, attack: .3, release: .6, amp: .13, rev: .7, bright: .35 })
    a.whoosh({ at: 2.7, dur: 1.9, apex: .8, amp: .14, hi: 3600 }); a.whoosh({ at: 5.9, dur: 1.7, apex: .66, amp: .3, hi: 6200 })
    a.pad({ base: 146.8, ratios: [1, -1.5, 2.25], at: 4.6, dur: 1.9, attack: .1, release: .9, amp: .22, rev: .7, bright: .4 })
    a.kick(7.02, .8, { f0: 110, f1: 32, decay: .7, rev: .6 }); a.tone({ f: 1174.7, at: 7.05, dur: 2.4, attack: .01, release: 2.2, amp: .1, rev: .9 })
    for (let i = 0; i < 20; i++) a.tick(8.8 + i * .062, .12, { f: 2400 + 170 * (i * 7 % 12), pan: (i % 5 - 2) / 2.5, rev: .3 })
    // chisel: one blow for the half, one for the whole
    const chisel = (t, k, f) => { a.hit(t, 3, 40, { amp: .32 * k, decay: .1, base: f }); a.noise(t, .16, .16 * k, { lo: 1800, hi: 9000, env: 'hit', rev: .35 }) }
    chisel(10.75, 1.2, 220); chisel(12.75, 1.2, 293.7)
    ;[0, 1, 2, 3, 4].forEach(i => { const t = edge(i), n = [73.4, 87.3, 65.4, 98, 110][i]
      a.kick(t, .62, { f0: 150, f1: 44, decay: .3 }); a.sub(t, STEP - .1, .12, { f: n / 2, attack: .01, release: .2 }); a.pluck({ at: t, f: n * 2, decay: 1.6, bright: .75, amp: .36 }); a.pluck({ at: t + .3, f: n * 3, decay: 1.2, bright: .65, amp: .24, pan: .5 })
      chisel(t + .22, .9, n * 4); chisel(t + STEP - .2, .7, n * 6) })
    // light on the move
    a.kick(LIGHT, .7, { f0: 160, f1: 34, decay: .8, rev: .5 }); a.shimmer({ at: LIGHT + .8, dur: SCAN - LIGHT - .6, density: 26, f: 587, ratios: [1, 1.5, 2, 2.25, 3], amp: .32, rev: .8 })
    a.pad({ base: 73.4, ratios: [1, -1.5, 2, -3], at: LIGHT, dur: 7.2, attack: .5, release: .8, amp: key([LIGHT, .22], [LIGHT + 2.2, .5], [LIGHT + 3.4, .3], [SCAN - .6, .55]), rev: .6, bright: .3 })
    a.pad({ base: 220, ratios: [1, -1.335, 2], at: LIGHT + 3.2, dur: 3, attack: .3, release: 1.4, amp: .26, rev: .8, bright: .35 })
    a.riser({ at: SCAN - 2.1, dur: 2.3, f0: 73, f1: 587, air: .5, amp: .3 })
    // stone again
    a.kick(SCAN + .25, .8, { f0: 170, f1: 30, decay: 1, rev: .5 }); a.drone({ base: 36.7, ratios: [1, 2, 3, 4.5], at: SCAN + .2, dur: END - SCAN - .5, attack: .05, release: .3, amp: .2, spin: .05, rev: .35 }); a.pad({ base: 146.8, ratios: [1, -1.5, 2, 3], at: SCAN + .2, dur: END - SCAN - .6, attack: .05, release: .8, amp: .24, rev: .6, bright: .4 })
    for (const d of [1.2, 1.4, 1.6]) chisel(SCAN + d, .8, 293.7 * (1 + d - 1.2)); beat(SCAN + 2, 1.3); beat(SCAN + 2.6, 1.3); chisel(SCAN + 2, .7, 220); chisel(SCAN + 2.6, .7, 330); chisel(SCAN + 3.2, 1, 146.8)
    a.whoosh({ at: END - 1.9, dur: 1.7, apex: .7, amp: .2, hi: 5000 }); beat(END - .62, 1.2)
    a.master({ peak: .85, fade: .15 })
  },
})
