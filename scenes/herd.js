// one video read three ways: what moves is followed, magnified, and raised into relief
import { scene, media, picture, points, forms, placeOf, insets, palette, group, rotate, translate, key, smooth } from 'moonview'

const v = await media('herd.mp4'), DUR = 11
const top = { at: [0, 1.215], size: 1.125 }
// points that live long enough to be worth a name; the liveliest three get a window
const tracks = v.marks.tracks.filter(t => t.xy.length > 20)
const run = t => t.xy.reduce((s, p, i, a) => s + (i ? Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) : 0), 0) / t.xy.length
const inner = t => t.xy.every(([x, y]) => x > .07 && x < .93 && y > .13 && y < .87), far = (a, b) => Math.hypot(a.xy[0][0] - b.xy[0][0], a.xy[0][1] - b.xy[0][1]) > .12
const stars = tracks.filter(t => t.xy.length > 80 && inner(t)).sort((a, b) => run(b) - run(a)).reduce((l, t) => (l.length < 3 && l.every(s => far(s, t)) ? [...l, t] : l), []).sort((a, b) => a.xy[0][0] - b.xy[0][0])
const spot = (s, n) => s.xy[Math.min(s.xy.length - 1, Math.max(0, n - s.from))]
const open = (i, t) => smooth(.8 + i * .4, 1.1 + i * .4, t) - smooth(DUR - .6, DUR - .3, t), slot = i => -.655 + i * .655, SIDE = 316

export default scene({
  title: 'herd', duration: DUR, fps: 30, format: '9:16',
  look: { grain: .12, vignette: 0 },
  params: { up: key([0, 0], [3, .4, 'inOut'], [8.6, .4], [11, 0, 'inOut']), tip: key([0, 0], [3, -.55, 'inOut'], [8.6, -.4, 'linear'], [11, 0, 'inOut']) },
  layers: [
    picture(v, { ...top, bw: 1, filter: 'red', contrast: 1.2, gain: .9 }),
    // light lifted by its own brightness, and coloured by it
    group([points(translate(rotate(forms.photo(v, { size: 1.125, relief: 'P.up', bw: 1, filter: 'red', levels: [.03, 1.1], res: 400 }), 'P.tip', 'x'), [0, -1.17, 0]), { n: 9e6, gain: .8 })],
      { post: [palette({ ramp: [[0, [0, 0, 0]], [.25, [.16, .03, .4]], [.5, [.85, .13, .3]], [.75, [1, .55, .1]], [1, [1, .97, .8]]] })] }),
  ],
  post: [insets(stars.map((s, i) => ({ from: f => placeOf(v, top, f)(spot(s, v.at(f.t))), to: [slot(i), .06], size: [SIDE, SIDE], zoom: 2.2, on: f => open(i, f.t), line: 0 })))],
  hud(h, f) {
    const on = placeOf(v, top, f), n = v.at(f.t), live = tracks.flatMap(t => { const p = t.xy[n - t.from]; return p ? [{ id: t.id, px: on.px(p) }] : [] })
    h.net(live, { labels: false, near: 170, links: 2, color: '#4d86ff' })
    stars.forEach((s, i) => h.fade(open(i, f.t), () => {
      const [x, y] = on.px(spot(s, n)), r = SIDE / 4.4, X = h.W / 2 + slot(i) * h.W / 2, Y = h.H / 2 - .06 * h.W / 2 - SIDE / 2
      h.hair(x - r, y - r, x + r, y - r, 1); h.hair(x + r, y - r, x + r, y + r, 1); h.hair(x + r, y + r, x - r, y + r, 1); h.hair(x - r, y + r, x - r, y - r, 1); h.hair(x, y + r, X, Y, .5)
      h.text(`${s.id}`.padStart(2, '0'), X - SIDE / 2, Y + SIDE + 32, { size: 24 }); h.text(`${spot(s, n).map(c => c.toFixed(3)).join('  ')}`, X + SIDE / 2, Y + SIDE + 32, { size: 24, align: 'right', alpha: .5 })
    }))
  },
  audio: a => {
    a.reverb({ mix: .5, decay: 3 })
    a.drone({ base: 55, ratios: [1, 1.5, 2], at: 0, dur: DUR, attack: 1.5, release: 1.5, amp: .14, spin: .05 })
    // a point found is a note: height is pitch, side is side
    const scale = [1, 1.125, 1.25, 1.5, 1.667, 2, 2.25, 2.5, 3, 3.333, 4]
    for (const t of tracks) { const [x, y] = t.xy[0], at = t.from / v.fps + (t.from ? 0 : .1 + x * 1.6); a.pluck({ at, f: 220 * scale[Math.floor((1 - y) * 10.99)], amp: .3, decay: 1.6, bright: .7, pan: x * 1.6 - .8, rev: .4 }) }
    a.master({ peak: .8, fade: .3 })
  },
})
