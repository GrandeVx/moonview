// one lamp crosses ten equations: it never leaves the eye, everything else exists only because it is lit by 1/r²
import { scene, form, points, field, bloom, streak, key, clamp, lerp, smooth, rng } from 'moonview'

// ── time: 120 bpm, every cut on a hit ────────────────────────────────────────────────────────────────────────
const DUR = [2, 2, 2, 2.5, 1.5, 2, 2, 2.5, 2, 3], T0 = DUR.map((_, i) => DUR.slice(0, i).reduce((a, b) => a + b, 0)), END = 21.5
const [POLES, HYPER, LISSA, SPHERE, TUNNEL, MOBIUS, WATER, FOURIER, GOLDEN, MOON] = DUR.keys()
const shotAt = t => { let k = 0; for (let i = 0; i < T0.length; i++) if (t >= T0[i] - 1e-5) k = i; return k }
const when = (i, j = i) => ({ when: [T0[i], T0[j] + DUR[j]], fade: 0 })

// ── cameras: u = seconds inside the shot, l = 1 in landscape ─────────────────────────────────────────────────
const CAM = [
  (u, l) => ({ yaw: -.16 + .1 * u, pitch: .3 - .04 * u, dist: 4.4, target: [0, 0, 0] }),
  (u, l) => ({ yaw: .3 + .25 * u, pitch: .42 - .1 * u, roll: .22, dist: 3.5 + l * .9, target: [0, 0, 0] }),
  (u, l) => ({ yaw: -.35 + .3 * u, pitch: .12, dist: 3.5 + l * .5, target: [0, 0, 0] }),
  (u, l) => ({ yaw: .1 * u, pitch: .1, dist: 3.4 - .12 * u, target: [0, 0, 0] }),
  (u, l) => ({ yaw: .05 - .04 * u, pitch: .03, dist: 3, target: [0, 0, 0], roll: .1 * u }),
  (u, l) => ({ yaw: .3 + .75 * u, pitch: .66 - .12 * u, roll: -.3, dist: 3.3 + l * .7, target: [0, 0, 0] }),
  (u, l) => ({ yaw: .12 - .1 * u, pitch: .2, dist: 3.6, target: [0, -.1, 0] }),
  (u, l) => ({ yaw: -.42 + .2 * u, pitch: .16, dist: 3.4 + l * .4, target: [0, 0, 0] }),
  (u, l) => ({ yaw: .2 + .16 * u, pitch: .92 - .06 * u, dist: 3.5 - .15 * u, target: [0, 0, 0] }),
  (u, l) => ({ yaw: 0, pitch: 0, dist: 4 - .1 * u, target: [0, 0, 0] }),
]
const FOC = 3 // focal length: at distance 3 the short side spans -1..1
const basis = c => {
  const b = [Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch)], f = b.map(x => -x)
  let r = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
  if (c.roll) { const C = Math.cos(c.roll), S = Math.sin(c.roll), q = r; r = r.map((x, i) => x * C + u[i] * S); u = u.map((x, i) => x * C - q[i] * S) }
  return { e: c.target.map((x, i) => x + b[i] * c.dist), f, r, u }
}
const world = (c, [x, y], z) => { const b = basis(c); return b.e.map((e, i) => e + b.f[i] * z + (b.r[i] * x + b.u[i] * y) * z / FOC) }
const screen = (c, p) => { const b = basis(c), d = p.map((x, i) => x - b.e[i]), o = v => d[0] * v[0] + d[1] * v[1] + d[2] * v[2]; return [o(b.r) / o(b.f) * FOC, o(b.u) / o(b.f) * FOC] }

// ── the two shots where the equation itself carries the lamp ─────────────────────────────────────────────────
const lissa = s => [.8 * Math.sin(2 * s + .5), 1.02 * Math.sin(3 * s), .5 * Math.sin(5 * s + 1)]
const LS = u => 1.2 + .97 * u
const NF = 14, MOONLINE = (() => { // outline of a crescent → its Fourier coefficients, largest first
  const N = 512, raw = [], R = .84, th = .75
  for (let i = 0; i < 400; i++) { const a = th + (2 * Math.PI - 2 * th) * i / 400; raw.push([R * Math.cos(a), R * Math.sin(a)]) }
  const px = R * Math.cos(th), py = R * Math.sin(th), cx = px - .12, r2 = Math.hypot(cx - px, py), b = Math.atan2(-py, px - cx)
  for (let i = 0; i < 300; i++) { const a = b - (2 * Math.PI + 2 * b) * i / 300; raw.push([cx + r2 * Math.cos(a), r2 * Math.sin(a)]) }
  const L = [0]; for (let i = 0; i < raw.length; i++) { const q = raw[(i + 1) % raw.length]; L.push(L[i] + Math.hypot(q[0] - raw[i][0], q[1] - raw[i][1])) }
  const P = []; for (let k = 0, i = 0; k < N; k++) { const s = L[raw.length] * k / N; while (L[i + 1] < s) i++; const q = raw[(i + 1) % raw.length], w = (s - L[i]) / (L[i + 1] - L[i]); P.push([lerp(raw[i][0], q[0], w) + .2, lerp(raw[i][1], q[1], w)]) }
  const c = []
  for (let n = -24; n <= 24; n++) { let x = 0, y = 0; P.forEach(([p, q], k) => { const a = -2 * Math.PI * n * k / N, C = Math.cos(a), S = Math.sin(a); x += (p * C - q * S) / N; y += (p * S + q * C) / N }); if (n) c.push([Math.hypot(x, y), n, Math.atan2(y, x), 0]) }
  return c.sort((a, b) => b[0] - a[0]).slice(0, NF)
})()
const FD = new Float32Array(MOONLINE.flat())
const tilt = .5
const fourier = s => { let x = 0, y = 0; for (const [a, n, p] of MOONLINE) { x += a * Math.cos(2 * Math.PI * n * s + p); y += a * Math.sin(2 * Math.PI * n * s + p) } return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt), 0] }
const FS = u => .12 + u / 2.5 * .97

// ── one continuous path on screen: position and velocity are equal on both sides of every cut ────────────────
const EQ = { [LISSA]: u => lissa(LS(u)), [FOURIER]: u => fourier(FS(u)) }
const FREE = { 0: { p: [-.62, .5], v: [0, 0] }, 1: { p: [.34, .06], v: [.35, -.35] }, 5: { p: [.12, .1], v: [-.2, .25] }, 6: { p: [-.18, .2], v: [.3, .2] }, 9: { p: [-.3, .2], v: [-.35, .2] }, 4: { p: [-.06, .02], v: [.3, .15] }, 10: { p: [0, 0], v: [0, 0] } }
const WAY = [0, 1].map(l => T0.concat(END).map((_, i) => {
  if (FREE[i]) return FREE[i]
  const s = EQ[i] ? i : i - 1, u = EQ[i] ? 0 : DUR[s], h = 1e-3, g = x => screen(CAM[s](x, l), EQ[s](x)), a = g(u), b = g(u + h)
  return { p: a, v: [(b[0] - a[0]) / h, (b[1] - a[1]) / h] }
}))
const BOW = { 0: [0, .16], 1: [-.1, .34], 3: [.0, .0], 4: [.1, -.12], 5: [-.34, -.3], 6: [.2, .1], 8: [.25, -.05], 9: [-.62, .12] }
const onScreen = (i, u, l) => {
  const A = WAY[l][i], B = WAY[l][i + 1], D = DUR[i], k = u / D, s = k * k * k * (k * (6 * k - 15) + 10), w = 16 * k * k * (1 - k) * (1 - k), q = .2
  return [0, 1].map(j => lerp(A.p[j], B.p[j], s) + A.v[j] * u * Math.exp(-u / q) * (1 - s) + B.v[j] * (u - D) * Math.exp((u - D) / q) * s + (BOW[i]?.[j] ?? 0) * w)
}
const DEPTH = { // how far from the camera the lamp is, per shot
  [POLES]: (u, c) => c.dist + .5 - .5 * u, [TUNNEL]: u => 2.4 + 7 * smooth(0, 1.5, u) ,
  [WATER]: (u, c) => c.dist + .5, [MOON]: (u, c) => c.dist + key([0, -.9], [1.4, .12, 'inOut'], [2.4, 1.3, 'inOut'])(u),
}
const lamp = f => {
  const i = shotAt(f.t), u = f.t - T0[i], l = f.aspect > 1 ? 1 : 0, c = CAM[i](u, l)
  if (EQ[i]) return EQ[i](u)
  if (i === GOLDEN) { // the lamp hovers at a fixed height over the disc
    const s = onScreen(i, u, l), b = basis(c), a = world(c, s, 1), H = .42, d = a.map((x, k) => x - b.e[k]); return b.e.map((e, k) => e + d[k] * (H - b.e[1]) / d[1])
  }
  return world(c, onScreen(i, u, l), (DEPTH[i] ?? ((_, c) => c.dist))(u, c))
}
const cam = k => f => { const i = shotAt(f.t); return CAM[i](f.t - T0[i], f.aspect > 1 ? 1 : 0)[k] ?? 0 }

// ── maths shared by all shaders ──────────────────────────────────────────────────────────────────────────────
const NP = 64, HOLES = 20, PINS = 520
const wgsl = `
fn inv2(p:vec3f,s:f32)->f32{ let d=p-P.light; return P.I0/(dot(d,d)+s); }                       // the only light there is
fn pole(k:u32)->vec4f{ let h=h4(k,77u); var p=vec2f((h.x-.5)*7.5,mix(-6.5,2.2,h.y)); let d=p-vec2f(-.1,.0); let r=length(d); p+=d/max(r,.01)*.42*exp(-r*r*2.); return vec4f(p,.5+1.1*h.z*h.z,h.w); }
fn segd(p:vec2f,a:vec2f,b:vec2f)->vec2f{ let e=b-a; let t=clamp(dot(p-a,e)/max(dot(e,e),1e-6),0.,1.); return vec2f(length(p-a-e*t),t); }
fn hole(k:u32)->vec3f{ let y=1.-2.*(f32(k)+.5)/${HOLES}.; let a=f32(k)*2.39996323; let r=sqrt(1.-y*y); return vec3f(cos(a)*r,y,sin(a)*r); }
fn ig(xy:vec2f)->f32{ return fract(52.9829189*fract(dot(floor(xy),vec2f(.06711056,.00583715)))+G.misc.x*.61803); }
fn wave(p:vec2f)->vec3f{ var h=0.; var g=vec2f(0.);                                            // height and gradient, deep water: w² = g k
  for(var i=0;i<10;i++){ let k=2.1*pow(1.42,f32(i)); let d=cs(1.35+1.9*sin(f32(i)*2.3)); let a=.062/pow(1.5,f32(i)); let q=dot(p,d)*k-sqrt(9.8*k)*T*.55+f32(i)*1.7; h+=a*sin(q); g+=a*k*cos(q)*d; } return vec3f(h,g); }
fn pin(k:f32)->vec2f{ return cs(k*2.39996323)*.062*sqrt(k); }`

// single scattering in fog, ∫ I0·V/r² ds. Equiangular samples along the ray make the 1/r² peak exact
const fog = (gain, tmax, vis, { pre = '', steps = 40, body = '', fns = '', res = .5, ...o } = {}) => field(`
  let to=P.light-ro; let D=dot(to,rd); let d=max(length(to-rd*D),.012); var tm=${tmax}; ${pre}
  let a0=atan2(-D,d); let a1=atan2(tm-D,d); var s=0.; let j=ig(xy);
  ${vis ? `for(var i=0;i<${steps};i++){ let x=ro+rd*(D+d*tan(mix(a0,a1,(f32(i)+j)/${steps}.))); s+=vis(x); } s/=${steps}.;` : 's=1.;'}
  col=vec3f(P.I0*${gain}*s*(a1-a0)/d); ${body}`, { fns: `${fns} ${vis ? `fn vis(x:vec3f)->f32{ ${vis} }` : ''}`, res, ...o })

const line = (body, o) => points(form(body, o), { gain: 1, ...o.look })

const CAP = [
  f => ['I = I0/r²', `I0 = ${f.P.I0.toFixed(2)}`],
  f => ['x² + z² - y²/c² = r0²', `r0 = ${(.8 * Math.cos(f.P.k / 2)).toFixed(3)}`],
  f => ['p = sin(2s+a), sin(3s), sin(5s+b)', `s = ${LS(f.P.u).toFixed(2)}`],
  f => ['L = ∫ V(x)·I0/r² dx', `V = ${HOLES} holes, r = ${f.P.k.toFixed(3)}`],
  f => ['s = f/z', `z = ${f.P.k.toFixed(2)}`],
  f => ['n(u + 2π) = -n(u)', `u = ${f.P.k.toFixed(2)}`],
  f => ['h = Σ a sin(k·x - ωt),  ω² = gk', `k = 2.10   ωt = ${(Math.sqrt(9.8 * 2.1) * .55 * f.t).toFixed(2)}`],
  f => ['z(t) = Σ c[n]·exp(i·n·t)', `n = ${NF}   t = ${(FS(f.P.u) * 2 * Math.PI % (2 * Math.PI)).toFixed(2)}`],
  f => ['θ = n·137.508°,  r² = c²n', `n = ${Math.floor(f.P.k)}`],
  f => ['I = I0·max(0, n·l)/r²', `phase = ${(Math.acos(clamp(f.P.k * 2 - 1, -1)) * 180 / Math.PI).toFixed(0)}°`],
]
const K = [ // the live value of each shot
  () => 0, u => 1.15 + .95 * smooth(0, 2, u), () => 0, u => .2 + .05 * Math.sin(u * 2.2), u => 2.4 + 7 * smooth(0, 1.5, u), u => 2 * Math.PI * clamp(u / 2),
  () => 0, () => 0, u => 150 + (PINS - 150) * smooth(0, 1.5, u), () => 0,
]

export default scene({
  duration: END, fps: 30, format: '9:16', seed: 3, shutter: .5, cuts: T0.slice(1), wgsl,
  params: {
    u: f => f.t - T0[shotAt(f.t)],
    light: lamp,
    k: f => { const i = shotAt(f.t), u = f.t - T0[i]; if (i === MOON) { const L = lamp(f), c = CAM[i](u, 0).dist, r = Math.hypot(...L); return .5 + .5 * L[2] / r } return K[i](u) },
    k2: f => { // how much of the lamp the moon hides
      const i = shotAt(f.t); if (i !== MOON) return 0
      const c = CAM[i](f.t - T0[i], 0), L = lamp(f), z = c.dist - L[2], a = Math.hypot(L[0], L[1]) / z, m = .5 / Math.sqrt(c.dist ** 2 - .25)
      return L[2] < 0 ? 1 - smooth(m - .006, m + .006, a) : 0
    },
    I0: f => smooth(0, .05, f.t) * (1 - smooth(END - .42, END - .1, f.t)) * (1 + .9 * f.hit('cut', .16) + .18 * f.hit('tock', .08)),
  },
  camera: { yaw: cam('yaw'), pitch: cam('pitch'), roll: cam('roll'), dist: cam('dist'), target: cam('target') },
  look: { exposure: 1, curve: 'film', grain: .14, vignette: .15 },
  layers: [
    // dust, seen only where the lamp is
    points(form(`let o=(h.xyz-.5)*vec3f(6.,6.,6.)+T*.05*vec3f(.4,.3,.2); pos=(fract(o/6.+.5)-.5)*6.; w=min(inv2(pos,.05),3.)*(.2+h.w*h.w*2.); size=.5+1.2*h.w;`, { strands: 2600 }), { n: 4e5, gain: .0035 }),

    // 0 · inverse square among poles, which cast their shadows through the fog
    fog(.020, 'min(11.,(-.95-ro.y)/min(rd.y,-1e-4))', `return shade_(x);`, { ...when(POLES), steps: 28,
      fns: `fn shade_(x:vec3f)->f32{ var v=1.; for(var k=0u;k<${NP}u;k++){ let p=pole(k); let s=segd(p.xy,P.light.xz,x.xz); if(s.y<.999&&s.y>.001){ let top=mix(P.light.y,x.y,s.y); if(top<p.z*2.-.95){ v*=ss(.010,.012+.03*s.y,s.x); } } } return v; }`,
      body: `if(rd.y<0.&&tm<11.){ let x=ro+rd*tm; let l=P.light-x; let q=dot(l,l); col+=vec3f(P.I0*.42*l.y/(q*sqrt(q)+.1)*shade_(x)); }` }),
    line(`let p=pole(id); pos=vec3f(p.x,-.95+2.*p.z*v,p.y)+vec3f((h.x-.5)*.006,0.,0.); w=inv2(pos,.02)+.03;`, { strands: NP, n: 3e6, look: { ...when(POLES), gain: .1 } }),

    // 1 · a hyperboloid made only of straight lines
    line(`let m=id%2u; let a=TAU*f32(id/2u)/64.; let s=select(-1.,1.,m==1u); let A=vec3f(.8*cos(a-s*P.k*.5),-1.05,.8*sin(a-s*P.k*.5)); let B=vec3f(.8*cos(a+s*P.k*.5),1.05,.8*sin(a+s*P.k*.5));
      pos=mix(A,B,v); w=inv2(pos,.012)*.6+.02;`, { strands: 128, n: 5e6, look: { ...when(HYPER), gain: .06 } }),
    line(`let a=TAU*v; pos=vec3f(.8*cos(a),select(-1.05,1.05,id==1u),.8*sin(a)); w=inv2(pos,.02)+.1;`, { strands: 2, n: 4e5, look: { ...when(HYPER), gain: .02 } }),

    // 2 · a Lissajous wire, traversed by the lamp
    line(`let s=TAU*v; pos=vec3f(.8*sin(2.*s+.5),1.02*sin(3.*s),.5*sin(5.*s+1.)); w=min(inv2(pos,.05),6.)+.5;`, { strands: 1, n: 2e6, jitter: 1, look: { ...when(LISSA), gain: .02 } }),
    line(`let s=TAU*v; let e=.02+.17*h.y; pos=vec3f(.8*sin(2.*s+.5+e*.5),1.02*sin(3.*s+e),.5*sin(5.*s+1.+e)); w=inv2(pos,.05)*exp(-e*7.);`, { strands: 60, n: 4e6, look: { ...when(LISSA), gain: .03 } }),

    // 3 · a perforated sphere: real shadows, marched through the fog
    fog(.14, '9.', `let R=.6; let o=P.light; let e=x-o; let L=length(e); let r=e/L; let b=dot(o,r); let t=-b+sqrt(max(b*b-dot(o,o)+R*R,0.)); if(L<t){ return .035; }
      let q=rotY((o+r*t)/R,-P.u*.45); var m=9.; for(var k=0u;k<${HOLES}u;k++){ m=min(m,length(q-hole(k))); } return 1.-ss(P.k-.022,P.k+.008,m);`, { ...when(SPHERE), steps: 56, res: .5 }),
    line(`let c=hole(id); let B=basis(c); let a=TAU*v; pos=.6*rotY(normalize(c+P.k*(B[0]*cos(a)+B[1]*sin(a))),P.u*.45); w=min(inv2(pos,.01),30.)*(.25+ss(-.1,.3,dot(normalize(pos),C.a.xyz-pos)));`, { strands: HOLES, n: 1e6, look: { ...when(SPHERE), gain: .012 } }),

    // 4 · a corridor of frames, each one smaller by 1/z
    line(`let e=f32(id); let z=2.5-(e+fract(P.u*1.6)-1.)*.42; let s=v*4.; let k=floor(s); let g=fract(s)*2.-1.; var p=select(select(select(vec2f(-1.,-g),vec2f(-g,1.),k<3.),vec2f(1.,g),k<2.),vec2f(g,-1.),k<1.);
      p*=select(vec2f(.62,1.0),vec2f(1.0,.62),G.res.x>G.res.y); p=rot(p,(e+fract(P.u*1.6))*.055*sin(P.u*1.3+.3)); pos=vec3f(p,z); w=inv2(pos,.05)+.05;`, { strands: 44, n: 5e6, look: { ...when(TUNNEL), gain: .15 } }),

    // 5 · a Möbius band with three half-twists around the lamp; satin by Lambert
    line(`let a=TAU*v; let tw=a*1.5+T*1.1; let y=(h.x*2.-1.); let edge=select(y,sign(y),id<40u); let e=vec3f(cos(a),0.,sin(a)); let bd=.3*edge; let R=.74+.05*sin(2.*a+T);
      let dir=e*cos(tw)+vec3f(0.,1.,0.)*sin(tw); pos=e*R+dir*bd; let tg=normalize(vec3f(-sin(a),0.,cos(a))*(R+bd*cos(tw))+bd*1.5*(-e*sin(tw)+vec3f(0.,1.,0.)*cos(tw))); let nn=normalize(cross(tg,dir));
      let l=P.light-pos; w=(pow(abs(dot(nn,normalize(l))),1.5)+.05)*inv2(pos,.05)*select(1.,2.2,id<40u);`, { strands: 700, n: 9e6, look: { ...when(MOBIUS), gain: .075 } }),

    // 6 · water: interfering waves, the lamp broken into glints
    line(`let z=3.1-10.2*pow((f32(id)+.5)/f32(strands),1.6); let W=3.6-z*.62; let xz=vec2f((v*2.-1.)*W,z); let k=wave(xz); pos=vec3f(xz.x,-.62+k.x,xz.y); let nn=normalize(vec3f(-k.y,1.,-k.z));
      let l=P.light-pos; let ld=normalize(l); let vd=normalize(C.a.xyz-pos); let sp=pow(max(dot(nn,normalize(ld+vd)),0.),130.); w=(3.*pow(max(dot(nn,ld),0.),2.)+30.*sp)*inv2(pos,.05)*W*.3;`, { strands: 230, n: 9e6, look: { ...when(WATER), gain: .26 } }),

    // 7 · epicycles: fourteen circles add up to a moon
    line(`var o=vec2f(0.); let s=mix(.12,1.09,P.u/2.5); let m=id%${NF}u; let kind=id/${NF}u; for(var j=0u;j<m;j++){ let c=DATA[D0+j]; o+=c.x*cs(TAU*c.y*s+c.z); } let c=DATA[D0+m]; let a=TAU*c.y*s+c.z;
      var p=o; if(kind==0u){ p+=c.x*cs(TAU*v); w=c.x*1.1; } else { p+=c.x*cs(a)*v; w=c.x*.9; } p=rot(p,${tilt}); pos=vec3f(p,0.); w*=min(inv2(pos,.12),4.)*.35+.22;`, { strands: NF * 2, n: 3e6, data: FD, look: { ...when(FOURIER), gain: .05 } }),
    line(`let s1=mix(.12,1.09,P.u/2.5); let s=s1-v*min(s1-.12+.03,1.); var p=vec2f(0.); for(var j=0u;j<${NF}u;j++){ let c=DATA[D0+j]; p+=c.x*cs(TAU*c.y*s+c.z); } p=rot(p,${tilt}); pos=vec3f(p,0.); w=.8+min(inv2(pos,.02),12.)*.4;`, { strands: 1, jitter: 1, n: 2e6, data: FD, look: { ...when(FOURIER), gain: .04 } }),

    line(`var p=vec2f(0.); for(var j=0u;j<${NF}u;j++){ let c=DATA[D0+j]; p+=c.x*cs(TAU*c.y*v+c.z); } pos=vec3f(rot(p,${tilt}),-.05*f32(id)); w=(inv2(pos,.06)+.12)*exp(-f32(id)*.03);`, { strands: 48, n: 6e6, data: FD, look: { ...when(FOURIER), gain: .12 } }),

    // 8 · golden angle: every seed is a pin, every pin throws its shadow away from the lamp
    field(`let t=-ro.y/rd.y; let x=ro+rd*t; let H=P.light.y; let e=x.xz-P.light.xz; let r=length(x.xz); var s=1.; let hp=.13;
      for(var k=1.;k<P.k;k+=1.){ let b=pin(k); let q=b+(b-P.light.xz)*hp/(H-hp); let g=segd(x.xz,b,q); s*=ss(.0,1.,(g.x-.006)/(.006+.014*g.y)+.0)*.94+.06; }
      let R=.062*sqrt(P.k)+.05; let f=P.I0*.13*H/pow(dot(e,e)+H*H,1.5)*(1.-ss(R-.05,R+.5,r)*.85); col=vec3f(f*s);`, { ...when(GOLDEN), blend: 'add', samples: 2 }),
    line(`let k=f32(id)+1.; let g=ss(0.,14.,P.k-k); let b=pin(k); pos=vec3f(b.x,.13*v*g,b.y); w=select(0.,1.,g>0.)*(inv2(pos,.02)*(.25+v)+.05);`, { strands: PINS, n: 4e6, look: { ...when(GOLDEN), gain: .04 } }),

    // 9 · the lamp goes behind a sphere: every phase of the moon, then none
    fog(.012, '12.', `let e=P.light-x; let L=length(e); let r=e/L; let b=dot(x,r); let c=dot(x,x)-.25; let h=b*b-c; if(b<0.&&h>0.&&-b-sqrt(max(h,0.))<L){ return 0.; } return 1.;`, { ...when(MOON), steps: 48, blend: 'over', res: 1, samples: 2,
      pre: `let mb=dot(ro,rd); let mh=mb*mb-dot(ro,ro)+.25; let hit=mh>0.; if(hit){ tm=-mb-sqrt(mh); }`,
      fns: `fn relief(q:vec3f)->f32{ var s=.5*fbm(q*2.2,5); for(var k=0;k<3;k++){ let f=3.1*pow(2.1,f32(k)); let w=worley(q*f+f32(k)*7.).x; s+=(ss(.0,.42,w)-.45*ss(.42,.75,w))*.16/f32(k+1); } return s; }`,
      body: `if(hit){ let p=ro+rd*tm; let n0=p/.5; let q=rotY(n0,.4); let e=.006; let h0=relief(q); let g=vec3f(relief(q+vec3f(e,0.,0.)),relief(q+vec3f(0.,e,0.)),relief(q+vec3f(0.,0.,e)))-h0; let G2=rotY(g/e,-.4);
        let nn=normalize(n0-.075*(G2-n0*dot(G2,n0))); let l=P.light-p; let mu=max(dot(nn,normalize(l)),0.)*ss(-.08,.1,dot(n0,normalize(l))); col+=vec3f(P.I0*2.3*mu/(dot(l,l)+.75)*(.55+.5*h0)); a=1.; } else { let b=sqrt(max(.25-mh,0.)); let p=ro-rd*mb; let l=P.light-p; col+=vec3f(P.I0*(1.+9.*P.k2)*(.09*exp(-(b-.5)/.010)+.035*exp(-(b-.5)/.07))/(dot(l,l)+.1)*ss(-.6,1.,-mb+0.*l.x)); }` }),

    // the lamp: same size on screen in every shot, blurred by its own speed
    points(form(`pos=P.light; let g=h4(i,9u); size=select(9.,2.6,g.x<.55);`, {}), { n: 120000, gain: f => .0024 * f.P.I0 * (1 - f.P.k2), name: 'lamp', post: [streak({ strength: .45, length: 1500, threshold: .6, falloff: .4 })] }),

    // plain fog around the lamp for the shots without shadows
    ...[[HYPER, MOBIUS], [HYPER, HYPER]].slice(1).map(([a, b]) => fog(.009, '12.', '', when(a, b))),
    fog(.009, '12.', '', when(LISSA)), fog(.009, '12.', '', when(TUNNEL, FOURIER)),
  ],
  post: [bloom({ strength: .4, radius: 300 })],
  hud: (h, f) => { const i = shotAt(f.t), [title, sub] = CAP[i](f); if (f.t < END - .3) h.minimal({ title, sub }) },
  audio: a => {
    a.bpm = 120; a.root = 55
    T0.forEach((t, i) => {
      a.mark('cut', t)
      a.kick(t, i ? .85 : 1, { f0: 240, f1: 44, decay: .26 })
      a.hit(t, [8, 9, 12, 6, 16, 10, 9, 12, 13.5, 8][i], 90 * (i % 2), { amp: .3, decay: .5, rev: .5 })
      a.noise(t, .1, .22, { lo: 2500, hi: 12000, env: 'hit', rev: .3 })
      if (i) a.noise(t - .25, .25, .1, { lo: 900, hi: 5000, env: 'swell', ev: false })
      for (let b = .5, n = 1; b < DUR[i] - .1; b += .5, n++) { a.tick(t + b, .16, { f: n % 2 ? 2600 : 1900, rev: .25, as: 'tock' }); if ((i + n) % 3 === 0) a.hit(t + b + .25, 24, 40, { amp: .09, decay: .12, rev: .5, ev: false }) }
    })
    // the lamp itself hums: a filament on the octave, thinner after every cut
    a.tone({ f: 110, amp: t => .07 + .1 * Math.exp(-(t - T0[shotAt(t)]) / .5), harm: [1, .25, .3, 0, .12], dur: END - .4, attack: .02, release: .1, rev: .3, ev: false })
    a.sub(0, END - .4, .16, { f: 55 })
    a.kick(END - .42, .5, { f0: 120, f1: 36, decay: .3, ev: false }); a.tick(END - .42, .25, { f: 3400, rev: .8, ev: false })
    a.reverb({ mix: .5, decay: 1.8 }); a.master({ peak: .9 })
  },
})
