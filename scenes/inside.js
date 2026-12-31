// a film in nine shots: an eye opens, we fall through its pupil, and at the bottom there is the eye again
import { sequence, timeline, key } from 'moonview'
import iris from './iris.js'
import plankton from './plankton.js'
import lace from './lace.js'
import orbit from './orbit-ascii.js'
import swarm from './swarm.js'
import reactor from './reactor.js'
import rain from './rain.js'

// every cut joins two round things: pupil → sphere → disc → planet → star → ring → cell → spark → eye
const shots = [
  { scene: iris, from: 4.2, dur: 10.3 },                                                       // it opens, and becomes a hole
  { scene: plankton, from: 11.9, dur: 5.6, trans: { kind: 'light', dur: 1, amount: 1.3 } },    // the other side: a sphere, a galaxy
  { scene: lace, from: 2.5, dur: 5.4, trans: { kind: 'spin', dur: .9 } },                      // its disc, folding
  { scene: orbit, from: 4.4, dur: 5, trans: { kind: 'noise', dur: 1.1 } },
  { scene: swarm, from: 8.3, dur: 5, trans: { kind: 'zoom', dur: .7 } },                       // a star that ends as a ring
  { scene: reactor, from: 9.4, dur: 5.2, trans: { kind: 'blur', dur: .6 } },                   // the same ring
  { scene: plankton, from: .6, dur: 4.4, trans: { kind: 'iris', dur: 1, soft: .5 } },          // a cell divides
  { scene: rain, from: 10.1, dur: 5, trans: { kind: 'dip', dur: .8 } },                        // someone
  { scene: iris, from: 0, dur: 4.2, trans: { kind: 'flash', dur: 1 } },                        // ends on the frame where the film begins: it loops
]
// the music is written on the cuts, wherever they are moved
const cuts = timeline(shots), END = cuts.at(-1).end

export default sequence(shots, {
  title: 'inside', fps: 30, format: '9:16',
  keep: .8, // the shots go on sounding under one long breath
  audio: a => {
    a.root = 55; a.reverb({ mix: .6, decay: 5, size: 1.6 })
    a.drone({ at: 0, dur: END, base: 36.71, ratios: [1, 1.5, 2, 3], amp: key([0, .1], [END * .22, .3], [END * .43, .16], [END * .63, .32], [END * .81, .12], [END, .1]), attack: .5, release: .5, spin: .02, rev: .4 })
    cuts.forEach(({ start, over }, i) => {
      if (!i) return
      a.whoosh({ at: start - .3, dur: over + .8, apex: .5, amp: .2, hi: 2400, angle: i % 2 ? [180, 0] : [0, 180] })
      a.sub(start + over / 2, 1.6, .4, { f: [36.7, 55, 36.7, 41.2, 55, 49, 36.7, 36.7][(i - 1) % 8], attack: .02, release: 1.2 })
    })
    // a heart, from the cell to the human
    for (let t = END * .74; t < END * .885; t += .86) for (const [d, g] of [[0, .4], [.27, .24]]) a.kick(t + d, g, { f0: 90, f1: 38, decay: .22, rev: .25, as: 'heart' })
    a.master({ peak: .8 })
  },
})
