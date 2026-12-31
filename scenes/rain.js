// Night rain: three lights braid into one, the one keeps changing shape at every hit, implodes, blows the rain away, and leaves a person of light
import { scene, form, forms, warp, repeat, morph, points, field, particles, key, pulses, bloom, star, wobble } from 'moonview'

const BEAT = 0.625                                   // 96 bpm
const BIRTH = 5 * BEAT                               // 3.125  the three become one
const HITS = [5, 7, 9, 11, 13, 15].map(b => b * BEAT) // a new body every two beats
const HOLD = 16.4 * BEAT                              // 10.25  the rain hangs in the air
const SHOCK = 17 * BEAT                              // 10.625
const MAN = [11.0, 12.4], GONE = [13.7, 15.8]

// k climbs one step at each hit: a fast jump that settles
const step = f => HITS.slice(1).reduce((k, t) => k + (f.t < t ? 0 : 1 - Math.exp(-(f.t - t) * 9) * Math.max(0, 1 - (f.t - t) / 0.9)), 0)
const skin = key([BIRTH, 0], [BIRTH + 0.35, 0.68, 'outCubic'], [9.7, 0.64], [HOLD, 0.05, 'inCubic'])
const hit = pulses(HITS, 0.28, 0.02)

const dolly = key([0, 4.7], [BIRTH, 4.1, 'inOut'], [HOLD - 0.6, 3.35, 'inOut'], [HOLD, 3.7, 'inOut'], [SHOCK + 0.5, 4.5, 'outCubic'], [16, 3.4, 'inOut'])

const shapes = morph([
  forms.jellyfish({ r: 0.66, length: 1.5, tentacles: 72, pulse: 5, y: 0.42, lum: 1.05 }),
  form(`let sh=f32(id%7u); let a=TAU*v; let R=.13+.125*sh; let tl=.32*sh+T*(.5-.06*sh); let r2=R*(1.+.05*sin(a*(5.+sh)+T*2.+sh)); let hh=(q.y-.5); let ph=hh*.55;
    pos=vec3f(cos(a)*cos(ph),sin(ph)*1.1,sin(a)*cos(ph))*r2; pos=rotX(rotZ(pos,.35*sin(tl)),1.05+.5*sin(tl*.8)); w=(.22+1.5*pow(abs(hh)*2.,14.))*(.5+.16*sh);`, { strands: 1400 }),
  forms.harmonics({ l: 6, m: 4, base: 0.42, amp: 0.55, wire: [36, 72] }),
  forms.flower({ petals: 7, layers: 4, open: '(.35+.45*P.open)', r: 1.0 }),
  repeat(forms.torus({ R: 0.7, r: 0.13, wire: [40, 10], wind: 2 }), 3, `pos=rotY(rotX(pos,.35+T*(.9-.5*k)),k*1.05+T*.4*(k-1.))*(1.-.24*k); w*=.2+.1*(2.-k);`),
  forms.knot({ p: 2, q: 5, strands: 72, spread: 0.075, twist: 7 }),
], { k: 'P.k', mode: 'flow', amount: 1.5, stagger: 0.5 })

const body = warp(shapes, `pos=rotZ(rotX(rotY(pos,T*1.1),.40+.30*sin(T*1.15)),.22*sin(T*.93))*P.size+P.c; w*=P.glow*pow(P.size/.6,1.6);`)
const man = warp(forms.figure({ pose: 'stand', size: 0.62, wire: 0.5 }), `
  let hy=(pos.y+.6)/1.2; let g=sat((P.gone*1.9-.75*(1.-hy)-.2*noise(pos*7.)-.18*h1(i*7u))/.95); let c=1.-sat(P.man*1.6-.6*h1(i*3u)); let up=curl(pos*2.3+vec3f(0.,-T*.5,T*.2));
  pos+=(up*(.16+.3*g)+vec3f(.5,1.1,.1)*(.25+h1(i*5u)))*g*g + vec3f(.08*up.x,1.6*c*h1(i*11u),.08*up.z)*c;
  let sl=.42+1.5*pow(sat(.5+.85*noise(vec3f(pos.x*30.,pos.y*3.+T*3.2,pos.z*30.))),2.); pos.y+=FLOOR+.605; w*=sl*(1.-g*g*g)*(1.-c);`)

/** the same light seen in the water: mirrored under the floor and shaken by the slope where the ray touches it */
const mirror = f => warp(f, `{ let pm=vec3f(pos.x,2.*FLOOR-pos.y,pos.z); let e=C.a.xyz; let H=mix(e,pm,(e.y-FLOOR)/max(e.y-pm.y,1e-3)); let sl=slope(H.xz,T); let d=length(pm-H);
  w*=step(FLOOR,pos.y)*puddle(H.xz)*.5; pos=pm+vec3f(sl.x*.7,-abs(sl.y)*1.6-.05*d*u.w*u.w,0.)*d; size=2.5; }`)

export default scene({
  duration: 16, format: '9:16', seed: 4, shutter: 0.6,
  params: {
    k: step,
    size: key([BIRTH - 0.05, 0.02], [BIRTH + 0.5, 0.66, 'outBack'], [9.7, 0.62], [HOLD, 0.012, 'inCubic'], [SHOCK, 0.008]),
    c: f => { const e = 1 - Math.max(0, Math.min(1, (f.t - 9.6) / 0.6)); return [0.09 * wobble(f.t * 0.6, 3) * e, 0.16 + 0.06 * wobble(f.t * 0.7, 5) * e, 0] },
    open: f => 1 - Math.exp(-Math.max(0, f.t - HITS[3]) * 2.2),
    glow: f => (f.t < BIRTH ? 0 : f.t > SHOCK ? Math.exp(-(f.t - SHOCK) * 9) : 0.8 + 0.45 * hit(f)),
    I: f => (f.t < BIRTH ? 0 : f.t > SHOCK ? 2.4 * Math.exp(-(f.t - SHOCK) * 3.2) : (0.8 + 1.5 * hit(f)) * (f.t < 9.7 ? 1 : 1 - 0.8 * Math.min(1, (f.t - 9.7) / 0.55))),
    r: f => skin(f) * (1 + 0.42 * hit(f)),
    fall: key([9.75, 1], [HOLD, 0.06, 'outCubic'], [SHOCK, 0.03], [SHOCK + 0.02, 0.2], [SHOCK + 0.9, 1, 'inOut']),
    man: key([MAN[0], 0], [MAN[1], 1, 'inOut']), gone: key([GONE[0], 0], [GONE[1], 1, 'linear']),
    mg: key([MAN[0], 0], [MAN[1], 1], [GONE[0], 1], [GONE[1] - 0.2, 0]),
    hw: f => (f.portrait ? 2.6 : 5.2),
  },
  camera: {
    yaw: f => 0.10 * Math.sin(f.t * 0.35), pitch: 0.1, dist: f => dolly(f) * (f.portrait ? 1 : 1.22),
    target: f => [0, f.portrait ? 0.02 : -0.3, 0], fov: 36.87, shake: f => 0.004 + 0.012 * hit(f) + 0.03 * Math.exp(-Math.max(0, f.t - SHOCK) * 5) * (f.t > SHOCK ? 1 : 0),
    aperture: 0.012,
  },
  look: { exposure: 1, curve: 'film', grain: 0.14, vignette: 0.25 },
  wgsl: `
const FLOOR=-.86; const BIRTH=${BIRTH}; const SHOCK=${SHOCK};
// ── three lights coming down, braided ──
fn lamp(k:f32,t:f32)->vec3f{ let s=sat(t/BIRTH); let a=TAU*k/3.+.7+1.5*t+6.*s*s*s*s; let r=(.78-.12*k)*pow(1.-s,.75); return vec3f(cos(a)*r,mix(1.75+.3*k,.16,1.-pow(1.-s,1.6)),sin(a)*r*.8); }
fn gust(p:vec3f,t:f32)->vec3f{ let g=.42*sin(t*.83+.6)+.3*sin(t*1.9+1.)+.55*noise(vec3f(p.x*.45-t*.5,p.y*.4,t*.35)); return vec3f(-.3+1.5*g,0.,.25*noise(vec3f(p.x*.4,p.y*.4,t*.5+7.))); }
/** light arriving at p from everything that shines */
fn lit(p:vec3f)->f32{ let d=p-P.c; var L=P.I*.62/(.16+dot(d,d)*1.4)*exp(-.5*dot(d,d));
  if(T<BIRTH){ for(var k=0;k<3;k++){ let e=p-lamp(f32(k),T); L+=.05*ss(0.,.6,T)/(.012+dot(e,e)*2.2)*exp(-1.5*dot(e,e)); } }
  if(P.mg>0.){ let e=p-vec3f(0.,clamp(p.y,FLOOR,FLOOR+1.15),0.); L+=P.mg*.30/(.05+dot(e,e)*2.4)*exp(-.9*dot(e,e)); }
  if(T>SHOCK&&T<SHOCK+1.2){ let fr=(length(d)-front(T)); L+=2.2*exp(-fr*fr/.018)*exp(-3.2*(T-SHOCK)); } return L; }
fn front(t:f32)->f32{ return 2.6*(1.-exp(-(t-SHOCK)*2.6)); }
// ── water ──
fn rings(p:vec2f,t:f32,cell:f32,per:f32,s:f32)->vec2f{ let g=p/cell+s*7.3; let c=floor(g); let tt=t/per+hash2(c+s*31.)*7.; let cy=c+floor(tt)*17.+s; let h=vec2f(hash2(cy),hash2(cy+57.3)); let f=fract(tt); let d=g-c-.35-.3*h; let r=length(d); let fr=f*.32;
  return d/max(r,.02)*sin((r-fr)*46.)*exp(-pow((r-fr)/.055,2.))*pow(1.-f,1.5)*ss(0.,.1,f); }
fn slope(p:vec2f,t:f32)->vec2f{ return .30*rings(p,t,.55,.9,1.)+.26*rings(p*rot2(.7),t,.33,.7,2.)+.055*vec2f(noise(vec3f(p*vec2f(5.,3.),t*1.1)),noise(vec3f(p*vec2f(5.,3.)+9.,t*1.1)))+.03*vec2f(noise(vec3f(p*17.,t*2.)),noise(vec3f(p*17.+5.,t*2.))); }
fn rot2(a:f32)->mat2x2f{ return mat2x2f(cos(a),sin(a),-sin(a),cos(a)); }
fn puddle(p:vec2f)->f32{ return .25+.95*ss(-.22,.2,fbm(vec3f(p*1.25,2.),3)); }
`,
  layers: [
    // the floor: every ripple is a small mirror tilted by its slope, asphalt grain sparkles between the puddles
    field(`if(rd.y<-.001){ let tt=(FLOOR-ro.y)/rd.y; let H=ro+rd*tt; if(tt<14.){ let s=slope(H.xz,T); let N=normalize(vec3f(-s.x*1.5,1.,-s.y*1.5)); let R=reflect(rd,N); let pd=puddle(H.xz);
        let far=exp(-.10*max(0.,tt-3.));
        let L=P.c-H; let ld=normalize(L); var g=P.I*(.055*pow(max(0.,dot(R,ld)),26.)*pd+.012/(.5+dot(L,L)));
        if(P.mg>0.){ let q=vec3f(0.,FLOOR+.55,0.)-H; g+=P.mg*(.10*pow(max(0.,dot(normalize(vec3f(R.x,R.y*.6,R.z)),normalize(vec3f(q.x,q.y*.6,q.z)))),30.)*pd+.012/(.12+dot(q.xz,q.xz)*2.)); }
        if(T<BIRTH){ for(var k=0;k<3;k++){ let l=lamp(f32(k),T)-H; g+=.05*ss(.2,1.,T)*pow(max(0.,dot(R,normalize(l))),60.)*pd; } }
        let gr=pow(sat(.5+.62*noise(vec3f(H.xz*150.,1.))+.35*noise(vec3f(H.xz*61.,4.))),5.)*4.; g*=.5+gr; g+=.0035*sat(R.y*2.)*far;
        if(T>SHOCK){ let rr=length(H-P.c)-front(T); g+=.35*exp(-rr*rr/.01)*exp(-3.6*(T-SHOCK))*(.4+gr); }
        col=vec3f(g*far); } }`, { name: 'floor' }),
    points(mirror(body), { name: 'bodyWater', n: 3e6, gain: 0.10, when: [BIRTH - 0.1, SHOCK + 0.5] }),
    points(mirror(man), { name: 'manWater', n: 2e6, gain: 0.3, when: [MAN[0], 16] }),

    // rain: real drops with mass. Wind carries them, the body of light parts them, the floor breaks them into splashes
    particles({
      name: 'rain', n: 200000, prewarm: 2, trail: { len: 3, every: 1, taper: 0.6 }, samples: 100, gain: f => (f.portrait ? 7.2 : 13), size: 0.9,
      init: `let H0=2.3; pos=vec3f((u.x*2.-1.)*P.hw-.12*(H0-u.y),H0+u.y*.5,mix(-2.6,2.3,u.z)); vel=vec3f(gust(pos,T).x,-3.4,0.); if(births<.5){ pos.y=mix(FLOOR,H0,u.y); } aux=vec4f(0.,.12+3.2*pow(h.w,7.),u.w,0.);`,
      step: `
        if(aux.x>.5){ acc+=vec3f(0.,-7.,0.)*P.fall-3.*vel*(1.-P.fall); if(pos.y<FLOOR&&vel.y<0.){ life=0.; } }
        else {
          acc+=follow(vel,vec3f(gust(pos,T).x*P.fall,-(3.+1.2*h.x)*P.fall,gust(pos,T).z*P.fall),4.+9.*(1.-P.fall));
          let d=pos-P.c; let r=max(length(d),.02); let nn=d/r; let skin=P.r*(1.05+.22*noise(nn*2.2+vec3f(0.,0.,T*1.3)));
          let pen=skin-r; if(pen>0.&&T>BIRTH&&T<SHOCK){ let vn=dot(vel,nn); let kp=(.25+1.1*h.y)*step(.13,h.z); vel-=nn*min(vn,0.)*.3*kp; acc+=nn*(12.+70.*pen)*kp*P.fall+normalize(vec3f(d.x,.0,d.z)+1e-4)*5.*P.fall; }
          if(T>SHOCK&&T<SHOCK+1.1){ let fr=(r-front(T))/.17; acc+=nn*330.*exp(-fr*fr)*exp(-2.2*(T-SHOCK)); }
          if(P.mg>.05){ let q=pos.xz; let lr=length(q); if(lr<.24&&pos.y<FLOOR+1.25){ acc+=vec3f(q.x,0.,q.y)/max(lr,.02)*24.*P.mg; } }
          if(pos.y<FLOOR){ pos.y=FLOOR+.002; let an=TAU*rnd().x; let s=rnd(); aux.x=1.; vel=vec3f(cos(an)*.38*s.x,.45+1.15*s.y*s.y,sin(an)*.38*s.x); life=.32; }
        }`,
      draw: `let L=lit(pos); let near=ss(1.9,.9,pos.z); let sheet=.45+1.1*sat(.5+1.3*noise(vec3f(pos.x*1.1-T*.9,pos.y*.35,pos.z*.8+T*.3)));
        w*=select(aux.y*sheet*(.05+L),.62*(.03+1.2*L),aux.x>.5)*select(near,1.,aux.x>.5); w*=ss(-.1,.5,T)*(1.-ss(15.45,16.,T));`,
    }),

    // three lights: a hard head and a bundle of filaments wound around its past
    points(form(`let k=f32(id%3u); let m=f32((id/3u)%11u); let age=v*1.15; let tt=T-age; let p=lamp(k,tt); let ph=TAU*m/11.+tt*(13.+2.*k); let r=(.012+.15*pow(v,1.2))*(.55+.45*sin(m*2.4));
      pos=p+vec3f(cos(ph)*r,.35*r*sin(ph*.5+m),sin(ph)*r)+.05*v*v*curl(p*2.+m*.1); w=step(-.35,tt)*pow(1.-v,2.2)*(.5+.5*h1(id*3u));`, { strands: 330 }), { name: 'braids', n: 1.4e6, gain: 0.055, size: 0.8, when: [0, BIRTH + 0.12], fade: 0.12 }),
    points(form(`let k=f32(i%3u); pos=lamp(k,T)+gauss3(u)*.0055; w=1.;`), { name: 'heads', n: 1e5, gain: 0.006, when: [0, BIRTH + 0.05], fade: 0.05 }),

    points(body, { name: 'body', n: 6e6, gain: 0.115, when: [BIRTH - 0.05, SHOCK + 0.4] }),
    points(form(`pos=P.c+gauss3(u)*.007; w=1.;`), { name: 'seed', n: 1e5, gain: f => f.t < BIRTH ? 0 : f.t > SHOCK ? 0.02 * Math.exp(-(f.t - SHOCK) * 7) : f.t > 9.9 ? 0.008 : 0.0008, when: [BIRTH, SHOCK + 0.5] }),
    points(man, { name: 'man', n: 4e6, gain: f => (f.portrait ? 0.21 : 0.14), when: [MAN[0], 16] }),
  ],
  post: [star({ threshold: 2.5, strength: 0.35, length: 240 }), bloom({ strength: 0.6, radius: 240 })],
  audio: a => {
    a.bpm = 96; a.root = 55; a.reverb({ mix: 0.7, decay: 3.6, size: 1.4 })
    const fall = key([0, 0], [0.8, 0.5], [BIRTH, 0.62], [9.75, 0.6], [HOLD, 0.02], [SHOCK, 0], [SHOCK + 1, 0.55], [15, 0.5], [16, 0])
    a.rain({ at: 0, dur: 16, amp: fall, density: 130, hiss: 0.5, rev: 0.25 })
    a.drone({ at: 0, dur: HOLD, amp: t => 0.10 + 0.12 * Math.min(1, t / 8), base: 55, ratios: [1, 1.5, 2, 3.02], attack: 1.5, release: 0.4 })
    ;[0, 1, 2].forEach(k => a.shimmer({ at: 0.3 * k, dur: BIRTH - 0.3 * k, amp: key([0, 0.02], [BIRTH, 0.16]), f: 660 * [1, 1.125, 1.5][k], density: 9 + 4 * k, rev: 0.7 }))
    a.riser({ at: BIRTH - 1.7, dur: 1.65, amp: 0.3, f0: 80, f1: 660, air: 0.7 })
    const notes = [55, 65.4, 49, 73.4, 58.3, 41.2]
    HITS.forEach((t, i) => {
      a.kick(t, 0.95, { f0: 210, f1: 38, decay: 0.55, as: 'morph', data: { k: i } })
      a.sub(t, 1.2, 0.5, { f: notes[i], rev: 0.1 })
      a.fm({ at: t, dur: 1.7, amp: 0.2, f: notes[i] * 4, ratio: 1.41, index: 4, bite: 0.35, rev: 0.8 })
      a.noise(t, 0.7, 0.24, { lo: 700, hi: 7000, env: 'hit', rev: 0.6 })
      if (i) a.whoosh({ at: t - 0.5, dur: 0.62, apex: 0.8, amp: 0.16, hi: 2600 })
    })
    a.riser({ at: 8.9, dur: HOLD - 8.9, amp: 0.4, f0: 60, f1: 900, air: 0.6 })
    a.mute(HOLD, SHOCK - HOLD)
    a.kick(SHOCK, 1.2, { f0: 260, f1: 30, decay: 1.1, as: 'shock' })
    a.sub(SHOCK, 2.6, 0.7, { f: 36 }); a.noise(SHOCK, 2.2, 0.5, { lo: 90, hi: key([SHOCK, 9000], [SHOCK + 1.6, 500]), env: 'hit', rev: 0.8 })
    a.pad({ at: MAN[0], dur: 16 - MAN[0], amp: 0.3, base: 110, ratios: [1, 1.5, 2, 2.25, 3], attack: 1.4, release: 1.8 })
    a.shimmer({ at: GONE[0], dur: 2, amp: 0.12, f: 880, density: 18, rev: 0.9 })
    a.master({ peak: 0.92, fade: 0.3 })
  },
})
