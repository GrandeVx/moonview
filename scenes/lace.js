// A comet of braided threads bursts into a doily of lace; space turns hyperbolic, the edge outgrows the radius and ruffles, breathes, implodes.
import { scene, points, form, key, bloom, smooth } from 'moonview'

const BURST = 2.15, IMPLODE = 10.25, END = 11.15
const SHEETS = 12

// ── the cloth ────────────────────────────────────────────────────────────────
// surf(k,a,s): where thread-space (angle a in turns, radius s 0..1) of sheet k sits in the world. P.kappa 0 = flat, 1 = hyperbolic.
const CLOTH = `
const LDIR=normalize(vec3f(.42,.62,.75));
struct Sh { h:vec4f, g:vec4f, kn:f32, N:f32, R:f32, th:f32, m1:f32, m2:f32, m3:f32 };
fn sheet(k:u32)->Sh{ var o:Sh; o.h=h4(k,51u); o.g=h4(k,52u); o.kn=f32(k)/${SHEETS - 1}.;
  o.N=floor(mix(40.,84.,o.kn)+o.g.x*8.); o.R=mix(.62,1.12,pow(o.kn,.8))*(.92+.16*o.g.y); o.th=mix(.82,1.98,pow(o.kn,.85))+.1*(o.g.z-.5);
  o.m1=3.+floor(o.h.x*2.99); o.m2=7.+floor(o.h.y*3.99); o.m3=17.+floor(o.h.z*6.99); return o; }
fn ruffle(o:Sh,a:f32,s:f32)->f32{ let A=TAU*a; let b=T*.35+o.h.w*TAU; let s2=s*s;
  return s*sqrt(s)*.40*sin(o.m1*A+o.h.x*40.+.3*b+.7*sin(2.*A+o.h.y*9.)) + s2*s*.25*sin(o.m2*A+o.h.y*50.+.5*sin(b)+1.1*sin(o.m1*A+o.h.z*7.)) + s2*s2*s*.085*sin(o.m3*A+o.h.z*60.+.8*sin(o.m2*A+b)); }
fn surf(o:Sh,a:f32,s:f32)->vec3f{ let A=TAU*a; let K=P.kappa; let b=T*.35+o.h.w*TAU; let s2=s*s;
  let pol=mix(1.42+.24*o.kn,o.th*mix(.62,1.08,s)+.05*sin(b),K)+ruffle(o,a,s)*K*mix(.42,1.08,ss(0.,.7,o.kn));
  let az=A+K*s2*(.05*sin(2.*o.m2*A+o.h.x*30.+b*.5)+.17*sin(o.m1*A+o.h.w*20.))+(o.kn-.5)*.5+T*.03*(1.-2.*o.g.w)+P.wind*(1.-s)*(1.+o.kn);
  let r=o.R*s*P.open*(1.+.025*sin(b*1.7-s*2.))*mix(.62+.38*o.kn,1.,K);
  return r*vec3f(sin(pol)*cs(az),cos(pol)); }
fn tilt(p:vec3f)->vec3f{ return rotX(rotY(p,-.42+P.turn),-.34); }
/** silver thread lit from the upper right */
fn silk(n:vec3f,sn:vec3f,V:vec3f,ao:f32,tone:f32)->vec3f{ let H=normalize(LDIR+V); let sf=sn*sign(dot(sn,V)+1e-6); let d=.5+.5*dot(n,LDIR); let ds=.5+.5*dot(sf,LDIR);
  let lit=ao*tone*(.16+1.7*d*d*mix(.18,1.,ds*ds)); let edge=pow(1.-abs(dot(sn,V)),2.5)*ao*tone*(.35+.65*d); let sp=pow(max(0.,dot(n,H)),22.)*1.1*ao; let e=mix(vec3f(.62,.58,.88),vec3f(.94,.96,1.),sat(lit*1.1)); return e*lit+vec3f(.93,.94,1.)*edge*.95+vec3f(sp); }
fn pearl(n:vec3f,V:vec3f,ao:f32)->vec3f{ let H=normalize(LDIR+V); let z=dot(n,V); let d=.5+.5*dot(n,LDIR); return (vec3f(.9,.91,1.)*(.3+1.7*d*d)+.5*vec3f(.8,.75,1.)*pow(1.-z,2.))*ao+vec3f(5.*pow(max(0.,dot(n,H)),70.)); }
/** picks the camera-facing side of a thread (or bead) */
fn tube(t:vec3f,V:vec3f,x:f32)->vec3f{ let q=normalize(cross(t,V)+vec3f(1e-5,0.,0.)); let f=normalize(cross(q,t)); let g=select(f,-f,dot(f,V)<0.); let c=x*2.-1.; return q*c+g*sqrt(max(0.,1.-c*c)); }
`
// ── the pattern: every sample picks a thread of the design ──────────────────
const lace = form(`
  let k=i%${SHEETS}u; let o=sheet(k); let N=o.N; let N1=1./N; let kd=h1(i^0x3c6ef372u); let t=u.y; let r4=h4(i,77u);
  let b1=.30+.07*o.g.y; let b2=.62+.06*o.g.z; let b3=.86; let AR=.13;
  var a0=0.; var s0=0.; var a1=0.; var s1=0.; let e=.004; var lift=0.; var rad=.0016; var bead=0.; var tone=1.; let j=floor(u.x*1e6);
  for(var c=0;c<2;c++){ let x=t+f32(c)*e; var a=0.; var s=0.;
    if(kd<.17){ let m=j%(3.*N); let q3=m%3.; let st=select(.10,.002,q3<.5); let tw=.16*N1*sin(x*22.+m*2.1)*x; a=(m+.5)/3.*N1+tw; s=mix(st,b1,x); lift=.6*cos(x*22.+m*2.1); }
    else if(kd<.47){ let m=j%(4.*N); let d=select(-1.,1.,(u32(m)&1u)==0u); let rows=9.; let g=floor(m*.5); a=(g*.5+d*x*rows*.25)*N1; s=mix(b1,b2,x); lift=.7*d*cos(PI*x*rows); rad=.00135; }
    else if(kd<.60){ let ring=j%3.; let p3=floor(j/3.)%3.; let sb=select(select(b1,b2,ring>.5),b3,ring>1.5); let ph=TAU*(x*N*2.+p3/3.); a=x; s=sb+.0085*sin(ph); lift=1.6*cos(ph); rad=.0019; }
    else if(kd<.77){ let m=j%N; let y=floor(j/N)%9.; let sp=(y/8.-.5); a=(m+.5+sp*1.0*pow(x,.75))*N1; s=mix(b2+.012,b3+.0-.03*(1.-4.*sp*sp)*0.,x)+.03*sin(PI*x)*(1.-abs(sp)*2.); }
    else if(kd<.90){ let m=j%N; let y=floor(j/N)%5.; if(y<3.){ a=(m+x)*N1; s=b3+AR*(1.-.27*y)*pow(sin(PI*x*.998+.003),.75); } else { a=(m+x*2.-.5)*N1; s=b3+AR*(.80-.22*(y-3.))*sin(PI*x); lift=2.; } rad=.0019; }
    else if(kd<.965){ let m=j%N; let y=floor(j/N)%7.; let c0=(y+.5)/7.; let l=TAU*x; let w0=.052; a=(m+c0+w0*sin(l))*N1; s=b3+AR*pow(sin(PI*c0),.75)+.012*(1.-cos(l)); rad=.0014; }
    else { let m=j%N; let y=floor(j/N)%4.; a=(m+select(select(.5,0.,y>.5),fract(y*.5)*.5+.25,y>1.5))*N1; s=select(select(b3+AR+.03,b3-.004,y>.5),b2,y>1.5); bead=1.; }
    if(c==0){a0=a;s0=s;}else{a1=a;s1=s;} }
  let ee=.0022; let p0=surf(o,a0,s0); let Pa=(surf(o,a0+ee*.35,s0)-p0)/(ee*.35); let Ps=(surf(o,a0,s0+ee)-p0)/ee;
  let sn=normalize(tilt(normalize(cross(Pa,Ps)+vec3f(0.,0.,1e-7)))); let tg=tilt(Pa*(a1-a0)+Ps*(s1-s0)); var p=tilt(p0); let V=normalize(C.a.xyz-p);
  let ru=ruffle(o,a0,s0); let ao=mix(.42,1.,ss(.05,.8,s0))*mix(1.,.38,ss(-.25,.5,ru)*P.kappa*ss(0.,.6,o.kn))*mix(1.12,.40,ss(.15,1.,o.kn)*P.kappa); let kt=select(select(select(1.2,.72,kd<.77),1.35,kd<.60),select(.62,.5,kd<.17),kd<.47); let tn=(.8+.4*o.g.w)*mix(kt*.42,mix(1.,kt,.55),ss(0.,.45,P.kappa)); let thin=min(1.,P.open*1.5+.1);
  if(bead>.5){ let z=1.-u.z; let rr=sqrt(1.-z*z); let nb=basis(V)*vec3f(rr*cs(TAU*u.w),z); let br=(.0040+.0045*0.)*thin; let mm=h1(u32(j%(4.*N))+k*977u); p+=nb*br*(.7+.7*mm)+sn*.002; let H=normalize(LDIR+V); col=pearl(nb,V,ao); }
  else { let nt=tube(normalize(tg+vec3f(1e-9,0.,0.)),V,u.z); p+=(nt+sn*lift)*rad*thin; col=silk(nt,sn,V,ao,tn)+vec3f(.93,.93,1.)*P.heart*(2.6*exp(-s0*o.R*9.)+.35*exp(-s0*o.R*3.))*(.4+.6*max(0.,dot(nt,V))); }
  pos=p; 
  // each sheet is crocheted outwards from the knot, the widest first; its front glows
  let gt=1.-sat((T-${BURST}-(1.-o.kn)*2.1)/1.5); let fr=1.35*(1.-gt*gt)-s0; if(fr<0.){ w=0.; } col+=vec3f(.9,.9,1.)*1.6*exp(-fr*16.)*step(.0001,gt);
`, { fns: CLOTH, n: 46e6 })

// ── a strip of the same lace, orbiting ───────────────────────────────────────
const ORBIT = `
fn band(x:f32,y:f32)->vec3f{ let A=TAU*x; let R=1.36+.05*sin(3.*A+T*.4)+.03*sin(5.*A-T*.6); let tw=.75*sin(2.*A+T*.5)+.35*sin(5.*A+1.+T*.3); let wd=.155+.03*sin(3.*A+2.);
  let c=vec3f(cos(A),0.,sin(A)); let up=vec3f(0.,1.,0.); let yy=y+.0*A; let off=c*sin(tw)*yy*wd+up*cos(tw)*yy*wd; let rf=.028*yy*yy*sin(31.*A+3.*yy)*c+.02*yy*yy*sin(47.*A)*up;
  let p=c*R+off+rf+up*(.06*sin(2.*A+1.+T*.35)); return rotZ(rotX(p,.34),-.46); }`
const ribbon = form(`
  let N=200.; let N1=1./N; let kd=h1(i^0x51ab33fu); let t=u.y; let j=floor(u.x*1e6); var x0=0.; var y0=0.; var x1=0.; var y1=0.; let e=.004; var lift=0.; var rad=.0019; var bead=0.; let sg=select(-1.,1.,(u32(j)&1u)==0u); let j2=floor(j*.5);
  for(var c=0;c<2;c++){ let q0=t+f32(c)*e; var a=0.; var y=0.;
    if(kd<.45){ let m=j%(4.*N); let d=select(-1.,1.,(u32(m)&1u)==0u); a=(floor(m*.5)*.5+d*q0*2.5)*N1; y=(q0*2.-1.)*.66; lift=.7*d*cos(PI*q0*10.); rad=.0013; }
    else if(kd<.60){ let p3=j2%3.; let l=floor(j2/3.)%2.; let ph=TAU*(q0*N*2.+p3/3.); a=q0; y=sg*(select(.66,.80,l>.5)+.022*sin(ph)); lift=1.5*cos(ph); rad=.0023; }
    else if(kd<.72){ let m=j2%(4.*N); a=(m+.5+.4*sin(PI*q0))*.25*N1; y=sg*mix(.66,.80,q0); }
    else if(kd<.90){ let m=j2%(N*.5); let l=floor(j2/(N*.5))%3.; a=(m+q0)*2.*N1; y=sg*(.80+(.30-.075*l)*pow(sin(PI*q0*.998+.003),.7)); rad=.0022; }
    else if(kd<.965){ let m=j2%(N*.5); let l=floor(j2/(N*.5))%7.; let c0=(l+.5)/7.; let g=TAU*q0; a=(m+c0+.05*sin(g))*2.*N1; y=sg*(.80+.30*pow(sin(PI*c0),.7)+.04*(1.-cos(g))); rad=.0017; }
    else { let m=j2%(N*.5); a=m*2.*N1; y=sg*.80; bead=1.; }
    if(c==0){x0=a;y0=y;}else{x1=a;y1=y;} }
  let ax=fract(x0); let gone=ss(0.,.03,P.belt-ax)*ss(0.,.03,ax-P.unbelt); if(gone<=0.){ w=0.; } let en=smoothstep(0.,.12,P.belt-ax)*smoothstep(0.,.12,ax-P.unbelt);
  let rx=T*.022+.30; let p0=band(x0+rx,y0*en); let ee=.002; let Pa=(band(x0+rx+ee*.3,y0*en)-p0)/(ee*.3); let Py=(band(x0+rx,y0*en+ee*4.)-p0)/(ee*4.); let sn=normalize(cross(Pa,Py)); var p=p0; let V=normalize(C.a.xyz-p); let near=ss(-1.4,1.2,p.z);
  let ao=mix(.42,1.05,near);
  if(bead>.5){ let z=1.-u.z; let nb=basis(V)*vec3f(sqrt(1.-z*z)*cs(TAU*u.w),z); let mm=h1(u32(j2%(N*.5))*2u+u32(sg+1.)); p+=nb*(.004+.007*mm*mm); let H=normalize(LDIR+V); col=pearl(nb,V,ao); }
  else { let nt=tube(normalize(Pa*(x1-x0)+Py*(y1-y0)),V,u.z); p+=(nt+sn*lift)*rad; col=silk(nt,sn,V,ao,1.); }
  pos=p*P.pull;
`, { fns: CLOTH + ORBIT, n: 18e6 })

// ── the comet: 5 plaits of threads following one path in time ────────────────
const PATH = `fn path(tau:f32)->vec3f{ let x=max(0.,(${BURST}-tau)/${BURST}); let r=2.5*pow(x,1.15); let ph=1.0-2.7*x; return vec3f(r*cs(ph)*vec2f(min(1.,.45+.55*G.res.x/G.res.y),1.),.9*x*sin(x*3.)); }`
const comet = form(`
  let lag=v*(.75+.5*h.x); let tau=T-lag*1.25; let c=path(tau); let d=normalize(path(tau+.004)-path(tau-.03)+vec3f(1e-6,0.,0.)); let X=normalize(cross(vec3f(0.,0.,1.),d)); let M=mat3x3f(X,cross(d,X),d);
  let g=f32(id%5u); let wd=.012+.18*pow(v,.95); let ph=TAU*g/5.+tau*7.; let A=TAU*h.y+tau*(9.+3.*h.z);
  pos=c+M*vec3f(wd*(vec2f(cos(ph),sin(2.*ph)*.6)+.42*cs(A)*(.4+.6*h.w)),0.)+.10*v*v*noise3(vec3f(tau*1.7,h.y*2.,g));
  w=pow(1.-v,1.4)*(.35+1.2*h.z*h.z)*ss(0.,.004,length(c)); if(u.w<.05){ pos=path(T)+inBall(u.xyz)*.013; w=1.6*step(T,${BURST}); }
`, { fns: PATH, n: 3e6, strands: 170 })

// ── sparks thrown by the burst; they hang, twinkle, and are swallowed at the end ──
const sparks = form(`
  let N=strands; let tau=T-v*mix(.02,.035,h.x); let q1=h4(id,9u); let age=max(0.,tau-${BURST}); let d=onSphere(q1.xy); let far=.5+2.1*q1.z; let fl=1.-exp(-age*(1.6+2.*h.y));
  let im=1.-pow(sat((tau-${IMPLODE}-.25*h.z)/.75),3.); var p=d*far*fl*im; p+=.09*fl*noise3(d*3.+vec3f(tau*.12,0.,h.w*5.)); let big=pow(h.w,14.);
  pos=p+inBall(u.xyz)*(.0013+.0045*big); w=(.35+7.*big)*(.65+.35*sin(T*(1.+3.*h.z)+h.x*TAU))*ss(0.,.05,age)*im*step(T,${END});
`, { n: 1.2e6, strands: 1700 })

const DIST = key([0, 3.7], [BURST, 3.55], [BURST + 1.4, 3.3, 'outCubic'], [IMPLODE, 2.85, 'inOut'], [12, 3])

export default scene({
  duration: 12, fps: 30, format: '9:16', shutter: .15, seed: 4,
  params: {
    open: key([BURST, .42], [BURST + 1.7, .93, 'outCubic'], [6, 1, 'inOut'], [IMPLODE, 1.05, 'inOut'], [END, 0, 'inExpo']),
    kappa: key([BURST + .55, 0], [6.3, 1, 'inOutCubic'], [IMPLODE + .1, 1.06, 'inOut'], [END, .5, 'in']),
    heart: key([BURST, 3], [BURST + 1.6, .5, 'outCubic'], [6, 1, 'inOut'], [IMPLODE, 1.2], [END, 5, 'inCubic']),
    wind: key([BURST, 2.6], [BURST + 1.7, 0, 'outCubic'], [IMPLODE, 0], [END, 2.4, 'inCubic']),
    turn: f => .05 * f.t + .10 * Math.sin(f.t * .5),
    belt: key([4.1, 0], [7.4, 1.08, 'inOutCubic']),
    unbelt: key([0, -.2], [IMPLODE - .5, -.2], [END - .1, 1.05, 'inCubic']),
    pull: key([0, 1], [IMPLODE, 1], [END, .05, 'inExpo']),
  },
  camera: { yaw: f => -.10 + .02 * f.t, pitch: .05, dist: f => DIST(f) * (f.portrait ? 1 : 1.3), target: f => f.portrait ? [.0, -.2, 0] : [-.0, 0, 0] },
  look: { grain: .12, vignette: .25, exposure: 1.25 },
  layers: [
    points(lace, { name: 'lace', solid: { thickness: .0035, coverage: .9 }, when: [BURST, END], fade: .02 }),
    points(ribbon, { name: 'ribbon', solid: { thickness: .0035, coverage: .9 }, when: [4.1, END], fade: .02 }),
    points(comet, { gain: .12, occluded: true, when: [0, BURST + 1.6] }),
    points(sparks, { gain: .035, occluded: true, when: [BURST, END] }),
  ],
  audio: a => { // glass and air: D lydian, everything high, one soft floor
    const D = a.note('D3'); a.root = D
    a.reverb({ mix: .5, decay: 4.5, size: 1 }); a.delay({ time: .375, feedback: .45, mix: .35 })
    a.noise({ at: 0, dur: BURST + .1, amp: t => .02 + .10 * (t / BURST) ** 3, lo: t => 1500 + 1500 * t, hi: t => 5000 + 4000 * t, env: 'swell', rev: .5 })
    for (let i = 0; i < 14; i++) { const x = i / 14; a.pluck({ at: BURST * (1 - (1 - x) ** 1.6) * .98, f: D * [4, 4.5, 5, 6, 6, 7.5, 8, 9][i % 8] * (i > 7 ? 2 : 1), decay: .5, bright: .5, amp: .05 + .09 * x, pan: .5 - x * .5, rev: .7, dly: .4 }) }
    a.mute(BURST - .09, .08)
    a.sub(BURST, 2.6, t => .34 * Math.exp(-(t > BURST ? t - BURST : t) * 1.5), { f: D / 4 }); a.noise({ at: BURST, dur: 2.2, amp: .16, lo: 2500, hi: 11000, env: 'hit', rev: .8, as: 'burst' })
    a.fm({ at: BURST, dur: 4, f: D * 4, ratio: 1.41, index: 2.2, bite: .6, amp: .12, attack: .004, release: 3, rev: .8 })
    a.pad({ at: BURST + .1, dur: END - BURST - .1, base: D, ratios: [1, 1.5, 2, 2.25, 3], amp: t => .32 + .05 * Math.sin(t * 1.4), attack: 2.4, release: .5, bright: .25 })
    a.pad({ at: 4.6, dur: END - 4.6, base: D * 2, ratios: [1.25, 1.40625, 1.875], amp: .18, attack: 2.5, release: .5, bright: .15, rev: .8 })
    a.shimmer({ at: BURST + .3, dur: IMPLODE - BURST, amp: .2, density: 16, f: D * 8, ratios: [1, 1.125, 1.25, 1.5, 1.875, 2, 2.25], grain: .22, rev: .8 })
    ;[[4.1, 5], [4.85, 6], [5.6, 7.5], [6.35, 9], [7.1, 8], [7.85, 5.625], [8.6, 6], [9.35, 7.5]].forEach(([t, k], i) => a.pluck({ at: t, f: D * k, decay: 1.4, bright: .35, amp: .26, pan: i % 2 ? .35 : -.35, rev: .8, dly: .5 }))
    a.riser({ at: IMPLODE - .7, dur: END - IMPLODE + .7, amp: .3, f0: D * 2, f1: D * 12, air: .8, rev: .4 })
    a.mute(END, .10); a.sub(END + .1, .8, .2, { f: D / 4 }); a.pluck({ at: END + .1, f: D * 6, decay: .8, bright: .2, amp: .10, rev: .9 })
    a.master({ peak: .8 })
  },
  hud: (h, f) => {
    const P = f.P, x = f.portrait ? h.W * .1 : 84, y = f.portrait ? h.H * .8 : h.H - 128, k = smooth(.5, 1.4, f.t) * (1 - smooth(11.3, 11.8, f.t))
    const stage = f.t < BURST ? 'thread' : f.t < 3.4 ? 'circle' : f.t < IMPLODE ? 'hyperbolic' : 'knot'
    h.fade(k, () => {
      h.text('Lace', x, y, { size: 34, weight: 400, halo: 1 })
      h.lines([`curvature ${P.kappa < .005 ? "0.00" : (-P.kappa).toFixed(2)}`, `edge / radius ${(2 * Math.PI * (P.kappa < .01 ? 1 : Math.sinh(2.2 * P.kappa) / (2.2 * P.kappa))).toFixed(2)}`], x, y + 36, { size: 19, lead: 26, alpha: .56, halo: 1 })
      h.text(stage, x + 270, y + 36, { size: 19, alpha: .56, halo: 1 })
    })
  },
  post: [bloom({ strength: .35, radius: 220, threshold: .5 })],
})
