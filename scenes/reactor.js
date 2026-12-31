// Audio-reactive template: a membrane driven by the spectrum, history as rings, kicks as shock waves. Put any music in TRACK.
import { scene, points, field, form, bloom, streak, smooth, lerp, clamp } from 'moonview'

const TRACK = null                    // or 'music.mp3' (from sounds/, or a path): everything below still works
const FROM = 0                        // seconds into the file
const D = 16

// ── reading the sound ────────────────────────────────────────────────────────
// No clock moves anything here. The film's own time is `flow`, the integral of loudness: silence stops the world.
const memo = new WeakMap()
function study(f) {
  let s = memo.get(f.audio); if (s) return s
  const N = Math.ceil(f.dur * 60) + 2, flow = new Float32Array(N), E = [], a = f.audio
  for (let i = 1; i < N; i++) flow[i] = flow[i - 1] + (.12 + .88 * f.feat('rms', i / 60)) * (f.feat('rms', i / 60) > .004 ? 1 : 0) / 60
  const get = n => a.events.filter(e => e.name === n).map(e => e.t).sort((x, y) => x - y)
  let kicks = get('kick'); if (kicks.length < 3) kicks = get('onset')
  // bars: four tracked beats, or two seconds when the music has no pulse
  const beats = get('beat'), bars = beats.length > 8 ? beats.filter((_, i) => i % 4 === 0) : Array.from({ length: Math.ceil(f.dur / 2) }, (_, i) => i * 2)
  if (bars[0] > .3) bars.unshift(0)
  for (let b = 0; b < bars.length; b++) { const t0 = bars[b], t1 = Math.min(bars[b + 1] ?? f.dur, f.dur); let e = 0, c = 0; for (let t = t0; t < t1; t += 1 / 60) { e += .5 * f.feat('low', t) + .3 * f.feat('mid', t) + .5 * f.feat('high', t); c++ } E.push(c ? e / c : 0) }
  // rank within this very track, so quiet music uses all the states too
  const lo = Math.min(...E), hi = Math.max(...E), state = E.map(e => (hi - lo < .04 ? 1 : 2 * clamp((e - lo) / (hi - lo))))
  s = { flow, kicks, bars, state }; memo.set(f.audio, s); return s
}
const flow = f => { const s = study(f).flow, x = clamp(f.t * 60, 0, s.length - 2), i = Math.floor(x); return lerp(s[i], s[i + 1], x - i) }
const morphState = f => { const { bars, state } = study(f); let b = 0; while (b + 1 < bars.length && bars[b + 1] <= f.t) b++; const len = (bars[b + 1] ?? f.dur) - bars[b]; return lerp(state[Math.max(0, b - 1)], state[b], smooth(0, .4 * len, f.t - bars[b])) }
/** birth times of the last four kicks; each keeps its slot, so motion blur never mixes two waves */
const lastKicks = f => { const t = Math.floor(f.t * f.fps + .01) / f.fps, k = study(f).kicks, o = [-99, -99, -99, -99]; for (let i = 0; i < k.length && k[i] <= t + .5 / f.fps; i++) o[i % 4] = k[i]; return o }
const kick = (f, d) => { let s = 0; for (const k of study(f).kicks) if (k <= f.t) s = Math.max(s, Math.exp(-(f.t - k) / d)); return s }

/** the same reading of the spectrum as band() in WGSL, once per frame instead of once per point */
const spec = (f, x, t) => { const { feats, nFeat } = f.audio, st = feats.length / nFeat, k = clamp(t * 60, 0, nFeat - 1), i = Math.floor(k), j = Math.min(i + 1, nFeat - 1), y = clamp(x) * (st - 17), b = Math.floor(y), c = Math.min(b + 1, st - 17), at = i => lerp(feats[i * st + 16 + b], feats[i * st + 16 + c], y - b); return lerp(at(i), at(j), k - i) }
const band = (f, x) => clamp((.4 * spec(f, x, f.t) + .35 * spec(f, x, f.t - .02) + .25 * spec(f, x, f.t - .045) - .25) / .75) ** 2.2
const level = b => f => band(f, (b + .4) / NB)

// everything leaves the centre at one speed: the rings, the shock waves, the light
const C = 1.55, NB = 9
const shared = `
const CS=${C};
fn band(x:f32,t:f32)->f32{ if(t<0.){return 0.;} let s=.4*spec(x,t)+.35*spec(x,t-.02)+.25*spec(x,t-.045); return pow(sat((s-.25)/.75),2.2); }
/** sum of the living shock waves at distance r from the centre: signed push, travelling at CS */
fn shock(r:f32)->f32{ var s=0.; for(var i=0;i<4;i++){ let a=T-P.kicks[i]; if(a<0.||a>2.5){continue;} let x=(r-.35-CS*1.5*a)/(.10+.10*a); s+=x*exp(-x*x)*-1.6*exp(-a*1.1)+.7*exp(-x*x)*exp(-a*1.1); } return s; }
/** spectrum -> harmonics: band b excites the mode l=b+2, so lows bend the whole body and highs only wrinkle it */
fn modes(th:f32,ph:f32)->f32{ var s=0.; let st=sin(th);
  for(var b=0;b<${NB};b++){ let l=f32(b)+2.; let m=floor(l*.5)+f32(b%2); var A=P.b8; if(b<4){A=P.b0[b];} else if(b<8){A=P.b4[b-4];}
    s+=A*pow(st,min(m,4.))*cos(m*ph+P.flow*(.9-.23*f32(b))*select(-1.,1.,b%2==0)+f32(b)*1.7)*cos((l-m)*th+f32(b))/(1.+.22*f32(b)); }
  return s; }
fn superf(a:f32,m:f32,n1:f32,n2:f32)->f32{ let c=pow(abs(cos(m*a*.25)),n2); let s=pow(abs(sin(m*a*.25)),n2); return pow(c+s,-1./n1); }
fn body(th:f32,ph:f32)->vec3f{
  let dis=modes(th,ph); let k1=ss(0.,1.,P.state); let k2=ss(1.,2.,P.state);
  let d=vec3f(sin(th)*cos(ph),cos(th),sin(th)*sin(ph));
  let R0=.66*(1.+.16*P.thump+(1.1-.4*k1)*dis);
  let sA=min(1.55,superf(ph+P.flow*.25,6.,.9-.25*P.thump,1.5)); let sB=min(1.4,superf(th*2.,4.,1.1,1.6));
  var p=d*R0; let star=vec3f(d.x*sA*sB,d.y*sB*.95,d.z*sA*sB)*.72*(1.+.12*P.thump+.5*dis);
  p=mix(p,star,k1);
  let t2=th*2.; let rr=.25*(1.+.25*P.thump+1.35*dis); let RR=.72+.1*P.thump; let tw=t2+ph*2.+P.flow*1.2;
  let tor=vec3f((RR+rr*cos(tw))*cos(ph),rr*sin(tw)*1.15,(RR+rr*cos(tw))*sin(ph));
  p=mix(p,tor,k2);
  return p*(1.+.22*shock(length(p)));
}
`
const NL = 150, NM = 84
const membrane = form(`
  let lat=id<${NL}u; var th:f32; var ph:f32;
  if(lat){ th=PI*(f32(id)+.5)/${NL}.; ph=TAU*v; } else { ph=TAU*f32(id-${NL}u)/${NM}.; th=PI*(.004+.992*v); }
  pos=body(th,ph); let e=.012; let nn=normalize(cross(body(th+e,ph)-pos,body(th,ph+e)-pos)+1e-7);
  let vd=normalize(P.eye-pos); let fr=pow(1.-abs(dot(nn,vd)),2.);
  let dis=modes(th,ph);
  w=select(.22,.5,lat)*(.16+1.9*fr+1.3*max(0.,dis))*mix(sin(th)+.05,1.,ss(1.,2.,P.state)); 
`, { strands: NL + NM, n: 3e6 })

// the past, as a landscape: angle is pitch (mirrored), radius is age, height is loudness then
const NR = 110
const history = form(`
  let r0=1.02; let ring=(f32(id)+fract(T*CS/3.6*${NR}.))/${NR}.; let age=ring*3.6/CS; let r=r0+ring*3.6;
  let an=TAU*v; let x=abs(fract(v*2.)*2.-1.); let s=min(1.3,band(.02+.9*x,T-age)*(1.+1.3*x));
  let dec=exp(-age*.55); let sk=shock(r);
  pos=vec3f(r*cos(an),-.34+.62*s*dec*(1.+.35*ring)+.07*sk,r*sin(an));
  w=(.05+3.2*s*s+1.4*max(0.,sk))*dec*ss(0.,.03,ring)*ss(1.,.8,ring)*r;
`, { strands: NR, n: 3e6 })

// a still cloud that only the kicks can move
const cloud = form(`
  let k=h4(id,331u); let r=1.05+4.6*pow(k.x,.8); let d=normalize(onSphere(k.yz)*vec3f(1.,1.2,1.)); let a=P.flow*.16/(.5+r*.3);
  let sk=shock(r); let q0=rotY(d*(r+.55*sk),a);
  pos=q0+.05*curl(q0*1.3+P.flow*.1);
  w=(.07+4.5*pow(k.w,12.))*(.35+14.*max(0.,sk))*ss(5.6,4.,r); size=.3+1.4*pow(k.w,12.);
`, { strands: 22000, n: 3e6 })

// sparks: each is born at a fixed moment, and flies only if the highs were loud at that moment
const sparks = form(`
  let L=.85; let tb=(floor(T/L-h.x)+h.x)*L; let age=T-tb; let fl=feat(9,tb); let hi=spec(.72+.27*h.y,tb)*ss(.12,.6,feat(3,tb));
  let e=hi*hi; let a=max(0.,age-v*.075*(1.+h.z)); let r4=h4(id,u32(max(0.,floor(T/L-h.x)))+7u);
  let th=acos(1.-2.*r4.x); let ph=TAU*r4.y; let p0=body(th,ph); let d=normalize(p0+.35*gauss3(r4));
  let sp=(1.+3.6*r4.z*r4.z)*e; pos=p0+d*sp*(1.-exp(-2.6*a))/2.6+vec3f(0.,-.35*a*a,0.)+.05*a*curl(p0*3.);
  w=step(.02,e)*step(0.,tb)*e*(.4+2.2*pow(r4.w,3.))*pow(max(0.,1.-age/L),1.6)*(1.-.8*v)*(1.+3.*exp(-age*14.));
`, { strands: 9000, n: 1.4e6 })

// the core is the sound itself: the last 60 ms, x = L, y = R, wound around the axis
const core = form(`
  let t=T-v*.06; let z=wav(t); let a=TAU*v*2.+P.flow; let q0=.3*mix(1.,1.7,ss(1.,2.,P.state));
  pos=vec3f(z.x*cos(a)-.25*sin(a)*z.y,z.y*1.2,z.x*sin(a)+.25*cos(a)*z.y)*q0*1.5+.003*gauss3(u);
  w=(1.-v)*(.15+P.loud);
`, { strands: 5, n: 5e5 })
// in the loudest state the torus opens and a column rises: height is frequency, width its level
const jet = form(`
  let up=select(-1.,1.,h.x<.5); let y=pow(v,1.1)*2.6; let s=band(.05+.9*v,T-y/CS*.4); let k2=ss(1.15,1.9,P.state);
  let a=TAU*h.y+y*(2.5+2.*h.z)-P.flow*3.; let rr=(.03+.3*s+.05*y)*sqrt(h.w);
  pos=vec3f(rr*cos(a),up*(.05+y),rr*sin(a)); w=k2*(.1+2.4*s)*ss(0.,.7,y+.12)*exp(-y*.7)*(.4+.6*P.thump);
`, { strands: 420, n: 1.2e6 })

function score(a) {
  a.bpm = 120; a.root = 55
  const s16 = a.beat(.25), B = a.bar(1), chords = [[1, 1.5, 2.4, 3.6], [.8, 1.6, 2.4, 3], [2 / 3, 1.3333, 2, 3.2], [.75, 1.5, 2.25, 3.3333]]
  // eight bars: air · pulse · groove · groove+ · break · build · full · full
  const K = ['x...............', 'x.......x.......', 'x.....x...x.....', 'x..x..x...x...x.', 'x...............', 'x...x...x...x...', 'x..x..x.x..x..x.', 'x..x..x.x..x..xx']
  const H = ['............x...', '....x.......x.x.', '..x...x...x...x.', '..x.x.x...x.x.xx', '........x.......', 'x.x.x.x.x.x.xxxx', 'x.xxx.xxx.xxx.xx', 'x.xxx.xxx.xxx.xx']
  const S = ['', '', '....x.......x...', '....x.......x..x', '', '............xxxx', '....x..x....x...', '....x..x....x.xx']
  const BS = ['', 'x.........x.....', 'x..x..x...x..x..', 'x..x..x.x.x..x.x', '', 'x.x.x.x.x.x.x.x.', 'x.xx.xx.x.xx.xx.', 'x.xx.xx.x.xx.xx.']
  for (let b = 0; b < 8; b++) {
    const t0 = b * B, c = chords[b >> 1], full = [.35, .5, .8, .9, .3, .75, 1, 1][b]
    a.pattern(K[b], s16, t0, t0 + B, t => a.kick(t, b ? .95 : .7, { decay: .24, punch: .35 }))
    a.pattern(H[b], s16, t0, t0 + B, (t, i) => a.noise({ at: t, dur: i % 4 === 3 ? .16 : .05, amp: .2 + .14 * full * (i % 2 ? .6 : 1), lo: 6500, hi: 15000, env: 'hit', rev: .12, pan: i % 2 ? .4 : -.4, as: 'hat' }))
    if (S[b]) a.pattern(S[b], s16, t0, t0 + B, t => { a.noise({ at: t, dur: .2, amp: .5, lo: 900, hi: 8000, env: 'hit', rev: .4, as: 'snare' }); a.hit({ at: t, k: 3.4, angle: 90, amp: .35, decay: .09 }) })
    if (BS[b]) a.pattern(BS[b], s16, t0, t0 + B, (t, i) => a.fm({ at: t, dur: .19, f: 55 * c[0] * (i % 5 === 3 ? 2 : 1), ratio: 1, index: 2.4 + full * 2.5, bite: .09, amp: .5, attack: .003, release: .05, rev: .04 }))
    // the chord opens with the energy; stabs answer the kick
    a.pad({ at: t0, dur: B + .5, base: 110, ratios: c, amp: .16 + .2 * full, bright: .2 + .6 * full, attack: b % 2 ? .05 : .5, release: .5, rev: .5 })
    if (full > .6) a.pattern('...x..x....x..x.', s16, t0, t0 + B, (t, i) => a.chord({ at: t, dur: .16, base: 220, ratios: c, amp: .26 * full, attack: .004, release: .1, rev: .4, dly: .5 }))
  }
  a.noise({ at: 5 * B, dur: B, amp: .3, lo: t => 300 * 2 ** ((t - 5 * B) * 2), hi: 12000, env: 'swell', rev: .3 })
  a.sub({ at: 6 * B, dur: 1.2, f: 41, amp: .7 }); a.noise({ at: 6 * B, dur: 1.8, amp: .35, lo: 2500, hi: 14000, env: 'hit', rev: .6 })
  a.duck(.55); a.delay({ time: a.beat(.75), feedback: .4, mix: .4 }); a.reverb({ mix: .5, decay: 1.8 }); a.master({ drive: 3, fade: .15 })
}

const eyeOf = f => {
  const yaw = .4 + flow(f) * .32, pitch = (f.portrait ? .8 : .56) + .18 * f.feat('x2') - .16 * f.feat('x0'), dist = 4.7 - .75 * f.feat('x0') - .16 * kick(f, .16)
  return [Math.sin(yaw) * Math.cos(pitch) * dist, Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist]
}
export default scene({
  duration: D, fps: 30, format: '9:16', seed: 3, shutter: .5, wgsl: shared,
  audio: TRACK ? { file: TRACK, from: FROM } : score,
  params: { flow, state: morphState, kicks: lastKicks, thump: f => kick(f, .13), loud: f => f.feat('rms'), eye: eyeOf, b0: [0, 1, 2, 3].map(level), b4: [4, 5, 6, 7].map(level), b8: level(8) },
  camera: { eye: f => f.P.eye, target: [0, 0, 0], roll: f => .08 * Math.sin(flow(f) * .8), fov: 40, aperture: .004, focus: f => 4 - .5 * f.feat('x0') },
  look: { exposure: f => .62 + .3 * f.feat('x1') + .3 * f.P.thump, grain: .2, vignette: .4 },
  layers: [
    points(cloud, { gain: .16, jitter: 1 }),
    points(history, { gain: .75 }),
    points(membrane, { gain: .36 }),
    points(jet, { gain: .3 }),
    points(core, { gain: .045 }),
    points(sparks, { gain: .2 }),
  ],
  post: [bloom({ strength: .7, radius: 220 }), streak({ strength: f => .22 * f.feat('high'), length: 500, threshold: 2 })],
})
