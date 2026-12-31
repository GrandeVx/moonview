// gaussian noise falls down its own score into four forms and dissolves again: the exact probability-flow ODE of a diffusion model
import { scene, points, forms, form, warp, diffusion, key, bloom, clamp, lerp, smooth, rotate } from 'moonview'

// ── one cycle: noise, condensation, form, dissolution ────────────────────────────────────────────────────────
const C = 3.5, N = 4, END = C * N, HIT = 1.75
const cyc = key([0, 0], [.12, 0], [HIT, 1, x => { const a = x * x * (3 - 2 * x); return lerp(x, a, .8) }], [2.6, 1], [C, 0, 'inOut']) // q: 0 = noise, 1 = form
const at = t => { t = ((t % END) + END) % END; const i = Math.min(N - 1, Math.floor(t / C)), u = t - i * C; return { i, u, q: cyc(u), out: u > 2.2 } }
// position on the chain  noise → A → noise → B → noise → C → noise → D → (the same noise)
const chain = t => { const { i, q, out } = at(t); return i === 0 && !out ? q : out ? i + 1 + (i === N - 1 ? -.5 : .5) * (1 - q) : i + .5 + .5 * q }
const RATE = t => { const { i, out } = at(t); return (i === 0 && !out ? 1 : .5) * (out && i === N - 1 ? -1 : 1) }
// the schedule: noise level at q (sigma(0) = 4 × the cloud, sigma(1) ≈ 0)
const SPREAD = .6, sigma = q => SPREAD * lerp(4 ** .25, .004 ** .25, q) ** 4

const moon = form(`
  let y=1.-2.*q.x; let a=TAU*q.y; let r=sqrt(1.-y*y); let n0=vec3f(cos(a)*r,y,sin(a)*r); let e=.012; let h0=relief(n0);
  let g=(vec3f(relief(n0+vec3f(e,0.,0.)),relief(n0+vec3f(0.,e,0.)),relief(n0+vec3f(0.,0.,e)))-h0)/e; let nn=normalize(n0-.16*(g-n0*dot(g,n0)));
  let L=normalize(vec3f(-.8,.35,.42)); let mu=max(dot(nn,L),0.)*ss(-.05,.12,dot(n0,L)); pos=n0*.82; w=select(0.,1.7*mu*(.35+.9*h0)+.012,n0.z>-.3);
`, { fns: `fn relief(p:vec3f)->f32{ var s=.62*fbm(p*1.7+3.,5)+.45; for(var k=0;k<4;k++){ let f=1.9*pow(1.9,f32(k)); let w=worley(p*f+f32(k)*7.3).x; s+=(1.6*bump(w,.40,.07)-ss(.40,.18,w))*.17/pow(1.45,f32(k)); } return s; }` })

const FORMS = [
  rotate(forms.klein(), .35),
  warp(forms.attractor('halvorsen'), `pos=rotZ(pos*.86+vec3f(-.02,.0,0.),.5);`),
  forms.jellyfish({ r: .52, y: .5 }),
  moon,
]
const LUM = [.4, .38, .46, .85] // light of each form once it is dense
const KEYS = { keys: 22, softness: .0016, spread: SPREAD }
const LIVE = `pos+=.05*ss(1.,0.,P.q)*curl(pos*1.4+vec3f(0.,0.,sin(TAU*T/${END}.)*.8)); `

export default scene({
  duration: END, fps: 30, format: '9:16', seed: 5, shutter: .5,
  params: {
    k: f => chain(f.t), q: f => at(f.t).q,
    s: f => sigma(at(f.t).q),
    tr: f => RATE(f.t) * .34 * smooth(1, .72, at(f.t).q),
  },
  camera: { yaw: f => .42 * Math.sin(2 * Math.PI * (f.t - 2.15) / C), pitch: f => .06 + .06 * Math.cos(2 * Math.PI * f.t / END), dist: f => (f.portrait ? 3.25 : 3.9) - .3 * at(f.t).q, aperture: .012 },
  look: { exposure: 1, curve: 'film', grain: .16, vignette: .2 },
  layers: [
    // every particle, one crisp dot: this is the noise
    points(warp(diffusion(FORMS, { ...KEYS, k: 'P.k', n: 262144 }), LIVE + 'size=.35;'), { n: 262144, gain: f => .21 * lerp(1, .5 * LUM[at(f.t).i], at(f.t).q) }),
    // the probability itself, continuous
    points(warp(diffusion(FORMS, { ...KEYS, k: 'P.k', n: 131072, seed: 2 }), LIVE), { n: 5e6, gain: f => .035 + .32 * LUM[at(f.t).i] * smooth(.6, 1, at(f.t).q) }),
    // trajectories of the ODE: where 5000 of them have just been
    points(warp(diffusion(FORMS, { ...KEYS, k: 'P.k-P.tr*h1(I.i^0x51ed27u)', n: 5120, seed: 3, smear: 0 }), LIVE + 'w=2.*pow(1.-h1(i^0x51ed27u),1.3);'), { n: 5e6, gain: f => .19 * smooth(.02, .35, at(f.t).q) * smooth(1, .8, at(f.t).q) * lerp(1.2, .55, at(f.t).q) }),
  ],
  post: [bloom({ strength: .4, radius: 280 })],
  hud: (h, f) => {
    const s = f.P.s, x = 84, y = h.captionY
    h.minimal({ title: "dx = -σ'σ ∇log p(x;σ) dt", sub: `σ = ${s.toFixed(3)}` })
    // the schedule: log σ over the whole film, and now
    const w = 300, hh = 34, y0 = y + 74, c = h.c, Y = t => y0 + hh * (1 - (Math.log(sigma(at(t).q)) - Math.log(.0024)) / Math.log(1000))
    c.save(); c.strokeStyle = h.fg; c.lineWidth = 1.2; c.globalAlpha = .42; c.beginPath()
    for (let i = 0; i <= 240; i++) c.lineTo(x + w * i / 240, Y(END * i / 240 * .99999))
    c.stroke(); c.globalAlpha = 1; c.fillStyle = h.fg; c.beginPath(); c.arc(x + w * f.t / END, Y(f.t), 4, 0, 7); c.fill(); c.restore()
  },
  audio: a => {
    // the same sigma sets the bandwidth: white noise around each partial narrows until it is a pitch
    a.root = 110
    const CH = [[1, 1.5, 2, 3], [.8, 1.6, 2, 3], [.6667, 1.3333, 2.5, 4], [.5, 1.5, 2.5, 4]]
    const wide = t => clamp(sigma(at(t).q) / 2.4, 0, 1) ** .42 // 1 = noise … 0 = form
    for (let j = 0; j < 4; j++) {
      const f = t => a.root * CH[at(t).i][j], b = t => 4.6 * wide(t)
      a.noise(0, END, t => .17 * (.25 + .75 * wide(t)), { lo: t => Math.max(40, f(t) * 2 ** (-b(t) * .45)), hi: t => Math.min(15000, f(t) * 2 ** b(t) * 1.06), env: 'flat', attack: .004, release: .004, rev: .12, angle: 45 * j, ev: false })
    }
    for (let i = 0; i < N; i++) {
      const t0 = i * C
      CH[i].forEach((r, j) => a.tone({ at: t0, dur: C, f: a.root * r, amp: t => .17 / (1 + j * .35) * (1 - clamp(wide(Math.min(t, t0 + C - 1e-4)) * 2.1, 0, 1)) ** 1.6, s: j % 2 ? -1 : 1, harm: [1, .22, .1], attack: .05, release: .05, rev: .45, ev: false }))
      a.kick(t0 + HIT, .5, { f0: 170, f1: 41, decay: .4, as: 'form' })
      CH[i].forEach((r, j) => a.hit(t0 + HIT + j * .07, r * 4, 60 * j, { amp: .16, decay: .6, rev: .6, ev: false }))
    }
    a.reverb({ mix: .5, decay: 1.6 }); a.master({ peak: .9 })
  },
})
