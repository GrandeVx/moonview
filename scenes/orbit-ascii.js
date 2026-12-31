// A hand lets go of a small rose moon; it rises, unfolds into a cathedral of turning rings, and folds back into the palm. ASCII, perfect loop.
import { scene, points, form, ascii, split, smooth } from 'moonview'

// The whole story, and the text on screen: this very function drives the picture.
function orbit(t) {
  const TAU = Math.PI * 2
  const breath = Math.sin(t / 12 * TAU)

  // THE PALM
  let rise = smooth(1.0, 3.6, t)
  let grip = 1 - smooth(0.5, 1.6, t)
  let sink = smooth(1.4, 3.8, t)

  // THE RELEASE
  let y = rise * 0.82
  let ripple = t / 12 * 9 // whole waves

  // THE CATHEDRAL
  let open = smooth(2.7, 6.2, t)
  let turn = t / 12 * TAU
  let glow = 0.4 + 0.6 * open

  // THE RETURN
  const home = smooth(8.4, 10.6, t)
  open *= 1 - home
  glow = 0.4 + 0.6 * open
  const fall = smooth(9.5, 11.5, t)
  y *= 1 - fall
  sink *= 1 - smooth(9.0, 11.2, t)
  grip += smooth(10.7, 11.9, t)

  return { y, open, turn, glow,
    grip, sink, ripple, breath }
}
const S = {}; for (const k of ['y', 'open', 'turn', 'glow', 'grip', 'sink', 'ripple', 'breath']) S[k] = f => orbit(f.t)[k]

// ── light ────────────────────────────────────────────────────────────────────
const LIGHT = `
const ROSE=vec3f(1.,.33,.40);
const FLOOR=-1.02;
fn sun()->vec3f{ return vec3f(0.,-.40+P.y,0.); }
/** key from the upper right, a cold rim from behind left, and the small rose moon as a lamp */
fn lit(p:vec3f,n:vec3f,alb:f32)->vec3f{ let V=normalize(C.a.xyz-p); let K=normalize(vec3f(.62,.62,.52)); let d=max(0.,dot(n,K)); let rim=pow(1.-max(0.,dot(n,V)),3.); let H=normalize(K+V);
  let s=sun()-p; let r2=dot(s,s); let l=max(0.,dot(n,normalize(s))); let up=.5+.5*n.y;
  return alb*(vec3f(.07+.13*up)+vec3f(1.,.98,.97)*(.95*d*d+.28*rim)+vec3f(.5)*pow(max(0.,dot(n,H)),30.))+ROSE*l*alb*P.glow*.085/(r2+.03); }
`
// ── the hand: bones by forward kinematics, skin = smooth union, normals from its distance field ──
const HAND = `
var<private> HA:array<vec4f,24>; var<private> HB:array<vec4f,24>; const NB=23u;
fn finger(j:u32,k:vec3f,sp:f32,len:f32,r:f32,c:vec3f){ var p=k; var el=0.; let ls=vec3f(.45,.31,.25)*len; for(var m=0u;m<3u;m++){ el+=c[m]; let d=vec3f(sin(sp)*cos(el),cos(sp)*cos(el),sin(el)); let e=p+d*ls[m]; HA[j+m]=vec4f(p,r*(1.-.11*f32(m))); HB[j+m]=vec4f(e,r*(.90-.12*f32(m))); p=e; } }
fn pose(){ let g=P.grip; let b=.03*P.breath;
  HA[0]=vec4f(-.055,.03,.0,.082); HB[0]=vec4f(-.165,.45,.0,.062); HA[1]=vec4f(-.02,.03,-.005,.085); HB[1]=vec4f(-.055,.485,-.012,.064); HA[2]=vec4f(.02,.03,-.005,.085); HB[2]=vec4f(.055,.465,-.010,.062); HA[3]=vec4f(.055,.03,.0,.080); HB[3]=vec4f(.155,.41,.004,.056);
  HA[4]=vec4f(.0,.02,-.01,.092); HB[4]=vec4f(.0,-.16,-.02,.090); HA[5]=vec4f(.0,-.16,-.02,.090); HB[5]=vec4f(.0,-.75,-.03,.140); HA[6]=vec4f(.0,-.75,-.03,.140); HB[6]=vec4f(.0,-2.2,-.03,.175);
  HA[7]=vec4f(.11,.12,.03,.075); HB[7]=vec4f(.13,.32,.02,.055);
  finger(8u,vec3f(-.165,.46,.0),-.20+.10*g,.400,.054,vec3f(.16+.16*g+b,.22+.24*g,.12+.20*g)); finger(11u,vec3f(-.055,.495,-.01),-.055+.03*g,.455,.056,vec3f(.12+.20*g+b,.20+.24*g,.12+.20*g));
  finger(14u,vec3f(.055,.475,-.01),.075-.04*g,.420,.053,vec3f(.16+.22*g+b,.22+.24*g,.12+.20*g)); finger(17u,vec3f(.155,.42,.0),.24-.12*g,.325,.046,vec3f(.20+.24*g+b,.22+.26*g,.14+.20*g));
  let t0=vec3f(-.06,.08,.03); let t1=vec3f(-.235+.02*g,.235,.115+.05*g); let t2=t1+.20*normalize(vec3f(-.42+.22*g,.82,.30+.10*g)); let t3=t2+.150*normalize(vec3f(-.20+.30*g,.95,.18+.10*g));
  HA[20]=vec4f(t0,.085); HB[20]=vec4f(t1,.064); HA[21]=vec4f(t1,.060); HB[21]=vec4f(t2,.050); HA[22]=vec4f(t2,.051); HB[22]=vec4f(t3,.039); }
fn cap(p:vec3f,j:u32)->f32{ let a=HA[j]; let b=HB[j]; let pa=p-a.xyz; let ba=b.xyz-a.xyz; let t=sat(dot(pa,ba)/dot(ba,ba)); return length(pa-ba*t)-mix(a.w,b.w,t); }
/** each finger melts along itself, then into the palm: neighbours never web together */
fn hsd(p:vec3f)->f32{ var d=9.; for(var j=0u;j<8u;j++){ d=smin(d,cap(p,j),.055); } d=smin(d,smin(cap(p,20u),smin(cap(p,21u),cap(p,22u),.016),.03),.07);
  for(var f=0u;f<4u;f++){ let k=8u+f*3u; d=smin(d,smin(cap(p,k),smin(cap(p,k+1u),cap(p,k+2u),.014),.014),.022); } return d; }
fn hn(p:vec3f)->vec3f{ let e=vec2f(.003,-.003); return normalize(e.xyy*hsd(p+e.xyy)+e.yyx*hsd(p+e.yyx)+e.yxy*hsd(p+e.yxy)+e.xxx*hsd(p+e.xxx)); }
const HS=.86; const REST=vec3f(.085,.965,.34);
fn hrot(p:vec3f)->vec3f{ return rotZ(rotX(rotY(p,.50),-.52),.50); }
fn toWorld(p:vec3f)->vec3f{ return hrot(p-REST)*HS+vec3f(0.,-.40,0.)+vec3f(.10,-.20,.05)*P.sink; }
`
const hand = form(`
  pose(); var j=0u; let k=u.x; if(k<.22){ j=5u+u32(u.w*2.); } else if(k<.5){ j=array<u32,8>(0u,1u,2u,3u,4u,7u,20u,20u)[u32(u.w*7.99)]; } else { j=8u+u32(u.w*14.99); }
  let a=HA[j]; let b=HB[j]; let M=basis(normalize(b.xyz-a.xyz)); let ln=length(b.xyz-a.xyz); let s=q.x*(ln+b.w)-0.*a.w; let t=min(1.,s/ln); let r=mix(a.w,b.w,t); let z=max(0.,(s-ln)/b.w); var p=mix(a.xyz,b.xyz,t)+M*vec3f(cs(TAU*q.y)*r*sqrt(max(0.,1.-z*z)),z*b.w);
  if(hsd(p)<-.06){ w=0.; } else { for(var m=0;m<2;m++){ p-=hn(p)*hsd(p); } let nn=hrot(hn(p)); let ao=mix(.45,1.,sat(hsd(p+hn(p)*.07)/.07)); pos=toWorld(p); col=lit(pos,nn,.9*ao)*ao; }
`, { fns: LIGHT + HAND, n: 2.2e6 })

const moon = form(`let nn=onSphere(q); pos=sun()+nn*(.125+.03*P.open+.003*P.breath); let V=normalize(C.a.xyz-pos); col=ROSE*(.42+.62*max(0.,dot(nn,normalize(vec3f(.5,.7,.6))))+.25*pow(max(0.,dot(nn,V)),2.));`, { fns: LIGHT, n: 1e6 })

// ── rings leave the moon like Saturn's, then tilt into a nave; every band is an arcade ──
const RINGS = 5
const rings = form(`
  let k=u32(pow(h1(i^0x5bd1u),1.8)*${RINGS}.); let fk=f32(k); let hh=h4(k,31u); let g0=sat(P.open*1.55-.55*fk/${RINGS - 1}.); let g=g0*g0*(3.-2.*g0); if(g<.002){w=0.;}
  let R=(.87-.125*fk)*mix(.16,1.,g)*ss(0.,.12,g); let N=floor(28.-4.*fk); let hw=(.098-.010*fk)*ss(0.,.5,g); let th=.013*ss(0.,.3,g);
  let A=TAU*q.x; let face=u.x; var y=0.; var r=R; var nn=vec3f(cos(A),0.,sin(A)); let ra=nn;
  let cx=fract(q.x*N)-.5; var hole=0.;
  if(face<.72){ y=u.y*2.-1.; let sg=select(-1.,1.,face<.40); r=R+sg*th; nn=nn*sg; let ax=abs(cx)/.33; let top=.60; let arch=select(length(vec2f(ax,max(0.,(y-.15))/.45))-1.,ax-1.,y<.15); if(arch<0.&&y>-.62){ hole=1.; } if(abs(y)>.80){ r+=sg*.006; } }
  else if(face<.88){ let sg=select(-1.,1.,face<.8); y=sg; r=R+(u.y*2.-1.)*th; nn=vec3f(0.,sg,0.); }
  else { let e=select(-1.,1.,u.z<.5); let yy=u.w*.77-.62; let axe=select(sqrt(max(0.,1.-pow((yy-.15)/.45,2.))),1.,yy<.15)*.33; y=yy; r=R+(u.y*2.-1.)*th; let aa=TAU*(floor(q.x*N)+.5+e*axe)/N; nn=vec3f(sin(aa),0.,-cos(aa))*e; pos=vec3f(cos(aa)*r,y*hw,sin(aa)*r); }
  if(face<.88){ pos=vec3f(cos(A)*r,y*hw,sin(A)*r); } if(hole>.5){ w=0.; }
  let s1=select(-1.,1.,(k&1u)==0u); let tl=g*(.30+1.25*fract(fk*.381966)); let az=fk*2.39996; let sp=s1*P.turn*(1.+floor(hh.x*1.99));
  pos=rotY(pos,sp); nn=rotY(nn,sp); pos=rotX(pos,tl); nn=rotX(nn,tl); pos=rotY(pos,az+s1*P.turn); nn=rotY(nn,az+s1*P.turn); pos+=sun();
  let V=normalize(C.a.xyz-pos); if(dot(nn,V)<0.){ nn=-nn; } let back=ss(.55,-.5,pos.z); col=lit(pos,nn,select(1.05,.62,(k&1u)==1u))*mix(1.15,.13,back);
`, { fns: LIGHT, n: 14e6 })

// moons riding the arcades
const moons = form(`
  let k=i%17u; let hh=h4(k,83u); let rk=f32(k%${RINGS}u); let g0=sat(P.open*1.55-.55*rk/${RINGS - 1}.-.02); let g=g0*g0*(3.-2.*g0); if(g<.01){w=0.;}
  let s1=select(-1.,1.,((k%${RINGS}u)&1u)==0u); let rr=(.020+.040*hh.y*hh.y)*g; let nn=onSphere(q); let R=(.87-.125*rk)*mix(.16,1.,g); let A=TAU*hh.x+P.turn*s1*(1.+floor(hh.z*2.));
  var c=vec3f(cos(A),0.,sin(A))*R+vec3f(0.,(.098-.010*rk+.02)*g,0.); let tl=g*(.30+1.25*fract(rk*.381966)); c=rotX(c,tl); c=rotY(c,rk*2.39996+s1*P.turn)+sun(); pos=c+nn*rr; col=lit(pos,nn,1.35)*mix(1.,.5,ss(.8,-.8,c.z))+vec3f(.05);
`, { fns: LIGHT, n: 2e6 })

// water: whole waves leaving the foot of the moon, brighter where they face the key
const floorForm = form(`
  let z=1.35-3.6*q.y; let x=(q.x*2.-1.)*(2.4+.25*(1.35-z)); let r=length(vec2f(x,z*1.0)); let ph=TAU*(r*5.2-P.ripple); let c=pow(.5+.5*cos(ph),5.);
  pos=vec3f(x,FLOOR+.012*cos(ph),z); let near=exp(-r*1.5); let a=.42*c*near*(.65+.35*P.glow); let refl=ROSE*exp(-(x*x*9.+z*z*2.))*(.10+.25*c)*P.glow*exp(-2.2*max(0.,P.y-.1)); col=vec3f(a)*ss(-2.25,-.9,z)*ss(2.6,1.2,abs(x))+refl;
`, { fns: LIGHT, n: 5e6 })

export default scene({
  duration: 12, fps: 30, format: '9:16', shutter: .1, seed: 2,
  params: S,
  camera: { yaw: f => .10 * Math.sin(f.t / 12 * Math.PI * 2), pitch: .17, dist: f => f.portrait ? 3.25 : 3.9, target: f => [0, f.portrait ? -.08 : -.02, 0] },
  look: { grain: 0, vignette: 0, exposure: 1.3, bg: [.028, .028, .030] },
  stage: split('auto', .7),
  layers: [
    points(floorForm, { solid: { thickness: .02 } }),
    points(hand, { name: 'hand', solid: { thickness: .012, coverage: 4 } }),
    points(moon, { name: 'moon', solid: { thickness: .01, coverage: 4 } }),
    points(rings, { name: 'rings', solid: { thickness: .005, coverage: 4 }, when: [2.6, 10.7] }),
    points(moons, { name: 'moons', solid: { thickness: .01, coverage: 4 }, when: [2.6, 10.7] }),
  ],
  post: [ascii({ cell: 12, chars: ` .,:;'"-_~=+/\\|()<>!?i1lcxzsoaeSOX0$#%@`, contrast: 1.25, gain: 2.1, tone: .55, bg: [.028, .028, .030] })],
  audio: a => { // one breath: up a ladder of fifths while the rings leave, the same ladder down as they come home
    const A = a.note('A2'); a.root = A; a.reverb({ mix: .45, decay: 3.2, size: .9 }); a.delay({ time: .5, feedback: .35, mix: .3 })
    a.pad({ at: 0, dur: 12, base: A, ratios: [1, 1.5, 2], amp: t => .10 + .20 * orbit(t).open, attack: 1.2, release: 1.2, bright: .3 })
    a.pad({ at: 2.8, dur: 7.6, base: A * 2, ratios: [1.25, 1.5, 1.875], amp: .16, attack: 2.4, release: 2.2, bright: .2, rev: .8 })
    a.sub(1.0, 10.4, t => .05 + .06 * orbit(t).open, { f: A / 2, attack: 1.5, release: 1.2 })
    a.pluck({ at: 1.0, f: A * 3, decay: 1.4, bright: .4, amp: .30, rev: .6, dly: .3 })
    const ladder = [4, 4.5, 5, 6, 7.5]
    ladder.forEach((k, i) => { a.pluck({ at: 2.9 + i * .5, f: A * k, decay: 1.6, bright: .45, amp: .30, pan: (i - 2) * .2, rev: .6, dly: .35 }); a.pluck({ at: 8.5 + (4 - i) * .42, f: A * k, decay: 1.2, bright: .3, amp: .24, pan: (2 - i) * .2, rev: .6, dly: .25 }) })
    a.every(.125, 6.2, 8.4, (t, i) => a.pluck({ at: t, f: A * [8, 9, 10, 12, 15, 12, 10, 9][i % 8], decay: .5, bright: .25, amp: .07, pan: Math.sin(i) * .6, rev: .8, ev: false }))
    a.shimmer({ at: 4, dur: 6, amp: .10, density: 14, f: A * 8, ratios: [1, 1.25, 1.5, 1.875, 2], grain: .2 })
    a.hit(11.45, 1.5, 0, { amp: .22, decay: .3 }); a.master({ peak: .75 })
  },
  hud: (h, f) => h.codeBelow({ source: String(orbit), loop: true, live: false, highlight: [] }),
})
