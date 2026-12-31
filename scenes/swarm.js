// Sixty-four heads weave around a sphere nobody drew; each lock and release is one event, heard, seen and written
import { scene, form, forms, warp, points, key, pulses, bloom, star, split, rng, clamp, smooth } from 'moonview'

const N = 64, FPS = 120, DUR = 14
const BEAT = 0.5, S16 = BEAT / 4
const PULL = 8.5, BURST = 9.5, CALM = 10.8
const R = 0.52
const r = rng(11), TAU = Math.PI * 2

// ── the score: who does what, when ──
const score = [], locked = new Set()
const put = (name, i, t) => score.push({ name, i, t })
//@ 0
for (let i = 0; i < N; i++) put('spark', i, 0.1 + i * 0.027)
//@ 1.75
for (let s = 14; s * S16 < PULL; s++) {
  const t = s * S16, dense = t < 3 ? 2 : t < 5 ? 3 : 4
  const flip = Math.floor(t / 2) % 2, want = flip ? 14 : 44
  for (let j = 0; j < dense; j++) {
    const i = Math.floor(r() * N), at = t + j * 0.012
    if (!locked.has(i) && locked.size < want) put('lock', i, at), locked.add(i)
    else if (locked.has(i) && locked.size > want - 12) put('release', i, at), locked.delete(i)
  }
}
//@ 9.3
put('bloom', N, BURST)
for (let i = 0; i < 24; i++) put('release', (i * 23) % N, BURST + 0.5 + i * 0.04)
//@ 10.9
for (let i = 0; i < N; i++) put('home', i, CALM + i * 0.024)
score.sort((a, b) => a.t - b.t)

// ── the flight: the same events steer the heads ──
const c = t => [0.26 * Math.sin(t * 0.9) * hold(t), 0.12 * Math.sin(t * 1.3) * hold(t), 0]
const hold = t => smooth(1.5, 3, t) * (1 - smooth(7.6, PULL, t))
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l) }
const data = new Float32Array(N * (DUR * FPS / 2 + 1) * 4)
const heads = Array.from({ length: N }, (_, i) => ({
  p: [-0.93, 0.05, 0], v: [1.9, 0, 0], s: 0, on: 0, born: 0.1 + i * 0.027,
  axis: unit([r() - 0.5, r() - 0.5, r() - 0.5]), h: [r(), r(), r(), r()], home: 1e9, burst: 0,
  out: (y => { const a = i * 2.39996, q = Math.sqrt(1 - y * y); return [Math.cos(a) * q, Math.sin(a) * q, y * 0.8] })(1 - 2 * (i + 0.5) / N),
}))
for (let k = 0, e = 0; k <= DUR * FPS; k++) {
  const t = k / FPS
  for (; e < score.length && score[e].t <= t; e++) {
    const h = heads[score[e].i], n = score[e].name; if (!h) continue
    if (n === 'lock') h.on = 1
    if (n === 'release') h.on = 0
    if (n === 'home') h.home = t
  }
  heads.forEach((o, i) => t >= o.born && steer(o, i, t))
  if (k % 2 === 0) heads.forEach((o, i) => data.set([...o.p, o.s], (k / 2 * N + i) * 4))
}
function steer(o, i, t) {
  const m = c(t), d = o.p.map((x, k) => x - m[k]), l = Math.hypot(...d) || 1e-3, n = d.map(x => x / l), a = [0, 0, 0]
  const go = (want, k) => { for (let j = 0; j < 3; j++) a[j] += (want[j] - o.v[j]) * k }
  if (t > o.home) { // a place on the last circle
    const w = TAU * i / N + 0.42 * (t - CALM), q = 0.62 + 0.05 * Math.sin(w * 3 + t)
    const g = [Math.cos(w) * q, Math.sin(w) * q * 0.94, Math.sin(w) * q * 0.34], k = 34
    for (let j = 0; j < 3; j++) a[j] += (g[j] - o.p[j]) * k - o.v[j] * 9.5
  } else if (t >= BURST) { // thrown out, then adrift
    if (!o.burst) { o.burst = 1; o.v = o.out.map(x => x * (3.0 + 1.6 * o.h[0])) }
    const w = [0.22 * Math.sin(3 * o.p[1] + t + o.h[1] * 6), 0.22 * Math.sin(3 * o.p[0] - t), 0]
    go(w, 3.4)
  } else if (t > PULL) { // everyone to the centre
    for (let j = 0; j < 3; j++) a[j] += -o.p[j] * 60 - o.v[j] * 7
    const w = cross([0, 0, 1], o.p); go(w.map(x => x * 9), 5)
  } else if (o.on) { // locked: a great circle, never the same one
    const w = unit(cross(o.axis, n)); go(w.map((x, k) => x * (0.75 + 0.5 * o.h[1]) - n[k] * (l - R) * 7), 14)
    for (let j = 0; j < 3; j++) a[j] -= n[j] * (l > R * 0.9 ? 1.5 : 0)
  } else { // free: a slow braid through the frame
    const u = t * 0.55 + o.h[2] * 9, rope = 1 - smooth(1.2, 2.6, t - o.born)
    const turn = o.h[3] < 0.5 ? 1 : -1
    const w = [
      Math.sin(2.1 * o.p[1] + u) + 0.6 * Math.cos(3.7 * o.p[2] + u) - turn * d[1],
      Math.cos(1.9 * o.p[0] - u) + 0.6 * Math.sin(3.1 * o.p[2] - u) + turn * d[0],
      0.8 * Math.sin(2.3 * o.p[0] + 2.9 * o.p[1] + u) - o.p[2],
    ]
    const e = unit(w), far = Math.max(0, Math.hypot(o.p[0], o.p[1]) - 0.95)
    go(e.map((x, k) => (x * 1.25 - o.p[k] * far * 3.5) * (1 - rope) + rope * [1.75, 0.5 * Math.cos(t * 2.2 + 1) + (o.h[0] - 0.5) * 0.5, (o.h[1] - 0.5) * 0.5][k]), 5)
    if (l < R * 1.06) for (let j = 0; j < 3; j++) a[j] += n[j] * 60 * (R * 1.06 - l) / R // it is there, though
  }
  for (let j = 0; j < 3; j++) { o.v[j] += a[j] / FPS; o.p[j] += o.v[j] / FPS }
  o.s += Math.hypot(...o.v) / FPS
}
const at = (i, t) => { const k = clamp(Math.round(t * FPS / 2), 0, DUR * FPS / 2), j = (k * N + i) * 4; return [data[j], data[j + 1], data[j + 2]] }
for (const e of score) e.pos = e.i < N ? at(e.i, e.t) : [0, 0, 0]
const live = t => { let n = 0; for (const e of score) { if (e.t > t) break; n += e.name === 'lock' ? 1 : e.name === 'release' && e.t < PULL ? -1 : 0 } return t < PULL ? n : 0 }
const names = ['spark', 'lock', 'release', 'bloom', 'home']

const fns = `
const N=${N}u; const KMAX=${DUR * FPS / 2}.;
fn head(D:u32,i:u32,t:f32)->vec4f{ let x=clamp(t*${FPS / 2}.,0.,KMAX-.001); let k=u32(x); return mix(DATA[D+k*N+i],DATA[D+(k+1u)*N+i],fract(x)); }
fn born(i:u32)->f32{ return .1+f32(i)*.027; }
fn frame3(d:vec3f)->mat3x3f{ let t=normalize(d+vec3f(1e-5,0.,0.)); let a=normalize(cross(t,vec3f(.13,.21,.97))); return mat3x3f(a,cross(t,a),t); }
fn gone(t0:f32)->f32{ return select(1.,exp(-(T-BURST)*7.),T>BURST&&t0<BURST); }
const BURST=${BURST}.0; const R=${R};
`.replace(/(\d\.\d)\.0/, '$1')

// two strands around every path: phase is the distance flown, so the pitch never stretches
const braid = form(`
  let k=id%N; let m=(id/N)%3u; let LEN=mix(3.4,1.1,ss(9.4,9.6,T))+.9*ss(11.5,13.,T); let age=v*LEN; let t0=T-age; let a=head(D0,k,t0); let b=head(D0,k,t0-.02);
  let F=frame3(a.xyz-b.xyz); let r0=.017*ss(.0,.10,v)*(1.+1.6*v)*(.12+.88*ss(.05,.9,length(a.xyz-b.xyz)*50.)); let ph=a.w*30.+f32(k)*1.7+f32(m)*PI;
  pos=a.xyz+F*vec3f(cs(ph)*r0,0.); if(m==2u){ pos=a.xyz+F*vec3f(inDisc(u.xy)*.012*(.3+v),0.); }
  w=step(born(k),t0)*gone(t0)*(1.-v)*select(1.,.35,m==2u)*(.30+2.8*exp(-age*7.));`, { fns, data, strands: N * 3, n: 5e6 })
const rods = form(`let k=i%N; let age=.085*u.x; let a=head(D0,k,T-age); pos=a.xyz+inBall(u.yzw)*.0055*(1.-6.*age); let b=head(D0,k,T-age-.02); w=step(born(k),T-age)*(.05+.95*ss(.05,1.2,length(a.xyz-b.xyz)*50.));`, { fns, data })
// the sphere only exists where somebody has just passed
const ghost = form(`
  let d=onSphere(q); var p=d; if(u.x<.38){ let L=34.; let y=(floor(q.x*L)+.5)/L*2.-1.; let a=TAU*q.y; p=vec3f(sqrt(1.-y*y)*cs(a),y).xzy; }
  p=rotX(rotY(p,T*.35),.5); let c=P.c; pos=c+p*R; var g=0.;
  let now=i32(T*60.); for(var k=0;k<i32(N);k++){ for(var j=0;j<3;j++){ let r1=DATA[i32(D0)+max(0,now-j*10)*i32(N)+k].xyz-pos; g+=1.4*exp(-dot(r1,r1)*105.)*(1.-.28*f32(j)); } }
  w=(.012+.44*g)*P.seen;`, { fns, data, n: 7e5 })
const petals = form(`
  let hh=h; let y=1.-2.*(f32(id)+.5)/f32(strands); let a=f32(id)*2.39996; let d=vec3f(sqrt(1.-y*y)*cs(a),y); let tt=max(0.,T-BURST);
  let far=(.50+.72*hh.x)*(1.-exp(-tt*(4.5+3.*hh.y)))*(1.-v*mix(.18,.96,exp(-tt*1.7))); let F=frame3(d); let ph=far*52.+hh.z*TAU+floor(u.x*2.)*PI;
  pos=d*far+F*vec3f(cs(ph)*.0075*ss(0.,.2,far)*ss(.04,.2,v),0.)+vec3f(0.,-.10*tt*tt,0.)+.10*tt*curl(d*1.4+vec3f(0.,0.,T*.2)); 
  w=step(1e-4,tt)*(pow(1.-v,1.3)+4.*ss(.10,.0,v))*(.04+ss(.05,.8,far))*exp(-max(0.,tt-.45)*2.2)*(.3+hh.w);`, { fns, strands: 420, n: 3e6 })

export default scene({
  title: 'swarm', duration: DUR, format: '9:16', seed: 2, shutter: 0.6, stage: split(),
  params: {
    c: f => c(f.t),
    locked: f => live(f.t),
    seen: f => smooth(1.6, 3, f.t) * (1 - smooth(PULL, PULL + 0.6, f.t)) + 0.55 * smooth(12, 13.4, f.t),
    pull: key([PULL, 0], [BURST, 1, 'inCubic'], [BURST + 0.02, 0]),
    bloom: pulses([BURST], 0.7), yaw: f => 0.35 * Math.sin(f.t * 0.45),
  },
  camera: {
    yaw: f => f.P.yaw, pitch: f => 0.12 + 0.08 * Math.sin(f.t * 0.6), aperture: 0.014,
    dist: key([0, 3.3], [2, 3.0, 'inOut'], [PULL, 2.55, 'inOut'], [BURST, 2.2, 'in'], [BURST + 0.7, 3.5, 'outCubic'], [DUR, 2.9, 'inOut']),
    shake: f => 0.003 + 0.03 * f.P.bloom,
  },
  look: { grain: 0.13, vignette: 0.15 },
  layers: [
    points(warp(forms.dust({ count: 26000, r: 1.7, flow: 0.5 }), `let d=length(pos-P.c); w*=.5+2.*P.bloom+1.6*exp(-d*d*3.);`), { name: 'dust', gain: 0.5 }),
    points(ghost, { name: 'ghost', gain: 0.10 }),
    points(braid, { name: 'braid', gain: f => 0.36 * (1 - smooth(13.4, 14, f.t)) }),
    points(rods, { name: 'rods', n: 5e5, gain: f => 0.055 * (1 - smooth(13.4, 14, f.t)) }),
    points(petals, { name: 'petals', gain: 0.62, when: [BURST, 12.5] }),
    points(form(`pos=gauss3(u)*(.012+.02*P.bloom); w=1.;`), { n: 2e5, gain: f => 0.05 * f.P.pull ** 2 + 0.09 * f.P.bloom ** 2, when: [PULL, 12] }),
  ],
  post: [star({ threshold: 3, strength: 0.25, length: 160 }), bloom({ strength: 0.6, radius: 220 })],
  audio: a => {
    a.bpm = 120; a.root = 55; a.reverb({ mix: 0.55, decay: 2.8, size: 1.2 }); a.delay({ time: 0.375, feedback: 0.4, mix: 0.35 })
    const scale = [1, 1.2, 1.333, 1.5, 1.8], tune = i => 220 * scale[i % 5] * 2 ** (Math.floor(i / 5) % 3)
    const angle = e => Math.atan2(e.pos[1], e.pos[0]) * 360 / TAU
    const v = e => ({ as: e.name, data: { i: e.i, pos: e.pos, text: `${e.name}(${String(e.i).padStart(2, '0')})` }, turn: angle(e) })
    const play = {
      spark: e => a.tick(e.t, 0.10, { f: 1800 + 60 * e.i, decay: 0.03, rev: 0.4, ...v(e) }),
      lock: e => a.pluck({ at: e.t, amp: 0.26, f: tune(e.i), decay: 1.1, bright: 0.6, rev: 0.4, dly: 0.25, ...v(e) }),
      release: e => a.fm({ at: e.t, dur: 0.5, amp: 0.10, f: tune(e.i) * 2, ratio: 1.41, index: 2, bite: 0.08, rev: 0.7, ...v(e) }),
      home: e => a.pluck({ at: e.t, amp: 0.16, f: 110 * scale[e.i % 5] * 2 ** Math.floor(e.i / 16), decay: 1.8, bright: 0.4, rev: 0.7, ...v(e) }),
      bloom: e => a.kick(e.t, 1.2, { f0: 260, f1: 32, decay: 1.0, ...v(e) }),
    }
    score.forEach(e => play[e.name](e))
    a.drone({ at: 0, dur: BURST - 0.12, amp: key([0, 0.12], [PULL, 0.26]), base: 55, ratios: [1, 1.5, 2, 2.4], attack: 0.8, release: 0.1 })
    a.whoosh({ at: 0, dur: 1.9, apex: 0.6, amp: 0.22, hi: 2400, angle: [180, 0] })
    a.every(BEAT, 2, PULL, (t, i) => a.kick(t, i % 4 ? 0.5 : 0.75, { f0: 180, f1: 45, decay: 0.22 }))
    a.every(BEAT, 4.25, PULL, t => a.noise(t, 0.06, 0.10, { lo: 6000, hi: 14000, env: 'hit' }))
    a.riser({ at: PULL - 0.6, dur: BURST - PULL + 0.5, amp: 0.4, f0: 55, f1: 880, air: 0.6 })
    a.mute(BURST - 0.1, 0.1)
    a.sub(BURST, 2.4, 0.6, { f: 36.7 }); a.noise(BURST, 1.8, 0.45, { lo: 120, hi: key([BURST, 11000], [BURST + 1.4, 600]), env: 'hit', rev: 0.8 })
    a.pad({ at: BURST + 0.4, dur: DUR - BURST - 0.4, amp: 0.26, base: 110, ratios: [1, 1.2, 1.5, 1.8, 2.4], attack: 1.6, release: 1.6 })
    a.master({ peak: 0.92, fade: 0.25 })
  },
  hud: (h, f) => {
    const { pic, panel, kind } = h.layout(), below = kind === 'below', t = f.t, ev = h.events(names), past = ev.filter(e => e.t <= t + 1e-6), last = past[past.length - 1]
    const on = smooth(0, 0.4, t), hot = past.filter(e => t - e.t < 0.7 && e.i < N)
    // panel
    h.rect(panel.x, panel.y, panel.w, panel.h, 1, true)
    const mx = below ? 84 : 44, x = panel.x + mx, y = panel.y + (below ? 30 : 60), w = panel.w - mx * 2, H = panel.h - (below ? 100 : 120), side = below ? 118 : 0, lw = 190
    const size = below ? 19 : 17, lead = size * 1.42, cw = w - lw - side - 64
    h.alpha = on
    const lit = s => Math.max(0, ...names.map(n => (s.includes(`'${n}'`) && !s.includes('const') ? 1.5 - (t - (past.findLast(e => e.name === n)?.t ?? -9)) / 0.22 : 0)))
    const code = h.code(x, y, cw, H, { size, lead, clip: true, typing: 3, highlight: s => clamp(lit(s)), scroll: g => SCROLL(g) })
    h.log(x + cw + 64, y + 15, { names, size: 16, lead: 22, rows: Math.floor(H / 22), w: lw })
    if (side) { // instruments
      const sx = x + w - side + 14, sw = side - 14; h.scope(sx, y, sw); h.graph(sx, y + 124, sw, 62, 'locked', { size: 14, digits: 0 }); h.graph(sx, y + 200, sw, 62, 'low', { size: 14 })
      h.graph(sx, y + 276, sw, 62, 'onset', { size: 14 }); const sp = heads.map((_, i) => { const a = at(i, t), b = at(i, t - 0.05); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 20 })
      sp.forEach((s, i) => h.hair(sx, y + 360 + i * (H - 370) / N, sx + 3 + Math.min(1, s / 2.4) * (sw - 3), y + 360 + i * (H - 370) / N, 0.3 + 0.6 * clamp(s / 1.6)))
    }
    // picture
    const px = i => h.at(at(i, t))
    const inside = p => p[2] > 0 && p[0] > pic.x + 8 && p[0] < pic.x + pic.w - 8 && p[1] > pic.y + 12 && p[1] < pic.y + pic.h - 8
    h.fade(1 - smooth(13.2, 13.8, t), () => {
      hot.slice(-9).forEach(e => { const p = px(e.i), a = 1 - smooth(0.3, 0.7, t - e.t); if (!inside(p)) return; h.frame(p[0] - 7, p[1] - 7, 14, 14, a); if (e.name !== 'spark' || e.i % 6 === 0) h.text(e.text, Math.min(p[0] - 4, pic.x + pic.w - 110), p[1] - 14, { size: 18, alpha: a, halo: 0.6 }) })
      // wires: every head the event touched → the line that did it
      const row = last && code.rows.filter(q => q.lit > 0.05 && q.alpha > 0.4 && !q.cont).pop(), gate = below ? [x + cw + 24, panel.y] : [panel.x, pic.y + pic.h * 0.62]
      const who = t > BURST && t < CALM ? heads.map((_, i) => i).filter(i => i % 2 === 0) : hot.map(e => e.i), ps = [...new Set(who)].map(px).filter(inside).map(p => [p[0], p[1]])
      if (ps.length) {
        h.fan(ps, gate, { alpha: t > BURST && t < CALM ? 0.24 * (1 - smooth(BURST + 0.6, CALM, t)) : 0.32 })
        if (row) { h.hair(...gate, gate[0], row.y, 0.56); const q = below ? Math.min(row.x1 + 10, x + cw) : row.x - 10; h.hair(gate[0], row.y, q, row.y, 0.56); h.dot(q, row.y, 5) }
      }
      const c0 = h.at(f.P.c); if (f.P.locked > 6) { h.marker(c0.slice(0, 2), { kind: 'cross', size: 14, alpha: 0.6, label: false }); h.text(`r = ${R}`, c0[0] + 12, c0[1] - 8, { size: 15, alpha: 0.6, halo: 0.6 }) }
    })
    // readout
    const k = n => past.filter(e => e.name === n).length, hx = pic.x + (below ? 84 : 44), y0 = pic.y + (below ? 234 : 60)
    const j = last ? Math.min(last.i, N - 1) : 0, p = at(j, t).map(v => (v < 0 ? '' : '+') + v.toFixed(2))
    h.table([['time', t.toFixed(2), 1], ['frame', String(f.n).padStart(3, '0'), 1], ['', '', 0], ...names.map(n => [n, String(k(n)).padStart(2, '0'), last?.name === n ? 1 : 0.1]), ['', '', 0], ['locked', String(f.P.locked), 0.8], ['head', String(j), 0.6], ['x', p[0], 0.6], ['y', p[1], 0.6], ['z', p[2], 0.6]], hx, y0, { size: 18, lead: 25, gap: 92 })
    h.alpha = 1
  },
})

// where the code panel reads: the score, then the flight, then the light
function SCROLL(g) { return key([0, 14], [1.6, 17], [3.2, 19], [3.8, 45, 'inOut'], [PULL - 0.4, 54], [PULL, 66, 'inOut'], [BURST - 0.1, 66], [BURST + 0.25, 27, 'outCubic'], [DUR, 33])(g) }
