// One continuous dive through a living dark-field microcosm: filaments, dividing cells, a ciliate, a radiolarian... that holds a galaxy.
import { scene, points, field, physarum, form, warp, rotate, key, bloom, smooth, lerp } from 'moonview'

// ── the path ─────────────────────────────────────────────────────────────────
const D = 18, HEART = -19.6, SHELL = 3.2                       // where the radiolarian lives, how big it is
const px = z => .55 * Math.sin(.42 * z), py = z => .4 * Math.sin(.31 * z + .6)
const path = z => { const k = 1 - smooth(10, 15.5, -z); return [px(z) * k, py(z) * k, z] }
const travel = key([0, 0], [5, -4.3, 'linear'], [10.6, -9.6, 'linear'], [12.4, -11.6, 'in'], [14.4, -15.9, 'linear'], [18, -17.35, 'out'])
// smooth the joints of the keys: a camera has mass
const eyeZ = t => { let s = 0; for (let i = -4; i <= 4; i++) s += travel(t + i * .16); return s / 9 }
const BREATH = 3.6                                              // one breath, in seconds: moves haze, light and air
const breath = t => .5 - .5 * Math.cos(Math.PI * 2 * Math.pow((t / BREATH) % 1, .8))
const BURSTS = [1.7, 4.3, 6.6, 8.5, 10.1, 11.5]                 // spores let go

const shared = `
fn lane(z:f32)->vec3f{ let k=1.-ss(10.,15.5,-z); return vec3f(.55*sin(.42*z)*k,.4*sin(.31*z+.6)*k,z); }
/** lines keep their brightness whatever the distance; water eats the far ones */
fn lit(p:vec3f)->f32{ let z=project(p).z; return clamp(2.4/max(z,.05),0.,7.)*exp(-.13*max(0.,z-2.5)); }
fn spot(k:u32,salt:u32)->vec3f{ let r=h4(k,salt); return vec3f(cs(TAU*r.x),0.)*(.4+1.05*r.y); }
`

// ── creatures ────────────────────────────────────────────────────────────────
// filament tufts: a short stem, 3–6 bundles of stiff hairs that bend and beat
const NT = 30, tufts = form(`
  let k=id%${NT}u; let a=h4(k,31u); let b=h4(k,57u); let c0=-1.2-f32(k)*.46-a.w*.2;
  let S=.38+.8*a.x*a.x; let ax=onSphere(a.yz); let sd=normalize(cross(ax,vec3f(.3,.9,-.2)));
  let c=lane(c0)+spot(k,71u)+.08*sin(T*.4+a.w*9.)*sd;
  let nb=3u+u32(b.x*3.9); let g=u32(h.x*f32(nb)); let gh=h4(k*16u+g,91u);
  let s=(f32(g)+.5)/f32(nb)-.5+(h.y-.5)*.16;
  let root=c+S*(ax*s*.8+sd*.28*(1.-4.*s*s));
  let gd=normalize(onSphere(gh.xy)+ax*s*2.2);
  let r=h4(id,5u); let d=normalize(gd+(.1+.26*b.y)*gauss3(r));
  let len=S*(.5+1.3*h.z*h.z)*(.55+.9*gh.z)*1.5;
  let bend=normalize(cross(d,sd)+.4*ax)*(b.z-.35)*1.3;
  let beat=sin(TAU*(v*(.7+b.w)-T*(.16+.25*a.w))+gh.w*TAU+h.w*1.2);
  pos=root+d*len*v+bend*len*v*v*.55+cross(d,bend)*beat*.12*len*v*v;
  let hero=pow(h.w,7.);
  w=(.05+.55*pow(1.-v,8.)+(.22+2.6*hero)*(.25+.75*pow(v,3.))*ss(1.,.985,v))*lit(pos)*(.4+.6*b.y);
`, { n: 3.6e6, strands: NT * 120 })

// the stems: braided protoplasm, dense and soft
const stems = form(`
  let k=id%${NT}u; let a=h4(k,31u); let b=h4(k,57u); let c0=-1.2-f32(k)*.46-a.w*.2;
  let S=.38+.8*a.x*a.x; let ax=onSphere(a.yz); let sd=normalize(cross(ax,vec3f(.3,.9,-.2)));
  let c=lane(c0)+spot(k,71u)+.08*sin(T*.4+a.w*9.)*sd; let up=cross(ax,sd);
  let s=(v-.5)*(.9+.5*h.x); let th=TAU*h.y+v*(3.+4.*h.z)+T*.5;
  pos=c+S*(ax*s*.9+sd*.28*(1.-4.*s*s)+(sd*cos(th)+up*sin(th))*.05*sqrt(h.w)*exp(-4.*s*s));
  w=lit(pos)*(.3+.7*b.y)*exp(-6.*s*s);
`, { n: 7e5, strands: NT * 40 })

// spores: tight pulsing buds that let go; r = R(1 - e^(-age)), then the water takes them
const NB = 46, spores = form(`
  let k=id%${NB}u; let a=h4(k,131u); let b=h4(k,157u); var c=lane(-1.6-f32(k)*.31)+spot(k,171u)*(1.+.4*a.x);
  var S=.16+.3*a.w*a.w; var age=2.+T*.25+a.y*4.; var hot=.55;
  ${BURSTS.map((t, i) => `if(k==${3 + i * 5}u){ c=lane(${(eyeZ(t) - 2.9).toFixed(2)})+vec3f(${[[-.55, .8], [.6, -.75], [.55, .9], [-.6, -.5], [.35, -.95], [-.7, .7]][i].join(',')},0.); S=.95; age=T-${t}; hot=1.9; }`).join('\n  ')}
  let e=select(.09+.012*sin(T*9.+h.x*6.),.12+.88*(1.-exp(-age*1.5))+.03*age,age>0.);
  let d=onSphere(h.xy); let isRay=step(h.z,.16); let r1=pow(h.w,.55);
  let R=S*e; let flash=exp(-max(age,0.)*2.2)*step(0.,age);
  pos=c+d*R*mix(r1,mix(.08,.5+.6*r1,v),isRay)+.12*S*curl(vec3f(h.xy*3.,T*.15+a.x*7.))*ss(0.,2.,age);
  w=mix(.7*(.2+2.5*pow(h1(id+77u),5.)),.5*(.3+.7*v),isRay)*lit(pos)*hot*(1.+3.*flash)*mix(1.,.35,ss(1.5,5.,age));
  size=mix(1.4,.3,isRay);
`, { n: 2.2e6, strands: NB * 420 })

// helical swimmers: a corkscrew driven through water, trailing its own flagella
const NH = 15, swimmers = form(`
  let k=id%${NH}u; let a=h4(k,231u); let b=h4(k,257u); let c=lane(-1.8-f32(k)*.82)+spot(k,271u)*.8;
  let d=normalize(onSphere(a.xy)*vec3f(1.,1.,.55)); let B=basis(d); let sp=.16+.3*a.z;
  let x=(T-8.*b.w)*sp; let s=x-v*(1.1+1.2*b.x);
  let cur=B[0]*sin(s*1.3+b.y*6.)*.45+B[1]*cos(s*.9)*.3;
  let j=f32((id/${NH}u)%3u); let R=(.018+.05*b.z)*(.25+.75*ss(0.,.12,v))*(1.+v);
  let ph=s*(20.+16.*a.w)+j*TAU/3.-T*2.4;
  pos=c+d*s+cur+(B[0]*cos(ph)+B[1]*sin(ph))*R+.004*gauss3(u);
  w=(.16+1.7*exp(-v*9.)+.25*exp(-v*2.))*lit(pos)*(.5+.8*b.x);
`, { n: 9e5, strands: NH * 24 })

// a cell dividing: surface of revolution of a Cassini oval, |p-a||p+a| = b², a grows past b and one becomes two
const CELL = [px(-6.2) - .1, py(-6.2) + .1, -6.2]
const cellFrame = `let C0=vec3f(${CELL.map(x => x.toFixed(3)).join(',')})+vec3f(.05*sin(T*.5),.04*cos(T*.37),0.); let A=P.split*.8; let Bq=.66-.12*P.split;`
const cell = form(`${cellFrame}
  let isIn=step(.72,h1(i+9u)); let x0=sqrt(max(0.,A*A-Bq*Bq)); let x1=sqrt(A*A+Bq*Bq);
  let x=mix(x0,x1,.5-.5*cos(PI*q.x))*select(-1.,1.,u.z<.5); let y=sqrt(max(0.,sqrt(4.*A*A*x*x+pow(Bq,4.))-x*x-A*A));
  let th=TAU*q.y; var p=vec3f(x,y*cos(th),y*sin(th)); let nn=normalize(vec3f((x-sign(x)*A)*1.,p.yz)+1e-4);
  p+=nn*.012*noise(p*5.+T*.6);
  let inner=isIn>.5; if(inner){ p=vec3f(sign(x)*A,0.,0.)+(p-vec3f(sign(x)*A,0.,0.))*pow(u.x,.45)*.93+.03*curl(p*3.+T*.2); }
  pos=C0+rotX(rotZ(rotY(p,.05+T*.05),.6),.25);
  let nw=rotX(rotZ(rotY(nn,.05+T*.05),.6),.25); let fr=pow(1.-abs(dot(nw,normalize(pos-C.a.xyz*0.-vec3f(P.eye.xyz)))),3.);
  w=select(.03+1.9*fr,.04+1.1*pow(max(0.,noise(p*13.+vec3f(0.,0.,T*.15))),2.),inner)*lit(pos);
`, { n: 2.2e6 })
// its spindle: microtubules from pole to pole, chromosomes riding them apart
const spindle = form(`${cellFrame}
  let s=v*2.-1.; let th=TAU*h.x; let rr=.26*sqrt(h.y)*(1.-s*s)*(1.-.75*P.split)+.004;
  var p=vec3f(s*(.34+A*.95),rr*cos(th),rr*sin(th));
  var ww=.25*(.4+h.z)*(1.-.8*ss(.75,1.,P.split));
  if(h.w>.72){ let kk=floor(h.z*13.); let hh=h4(u32(kk),401u); let sg=select(-1.,1.,h.x<.5);
    p=vec3f(sg*(.02+A*.93),.14*(hh.x-.5)*1.4,.14*(hh.y-.5)*1.4)+vec3f(-sg*abs(v-.5)*.1,(v-.5)*.09*hh.z,(v-.5)*.09)+.008*gauss3(u); ww=.9; }
  pos=C0+rotX(rotZ(rotY(p,.05+T*.05),.6),.25); w=ww*lit(pos);
`, { n: 7e5, strands: 700 })

// Bacillaria: a raft of diatoms that slide along each other in a travelling sine
const RAFT = [px(-10.6) + .1, py(-10.6) - .55, -10.6], NR = 26
const raft = form(`
  let k=f32(id%${NR}u); let ln=id/${NR}u; let kk=k-${NR / 2}.;
  let sl=.5*sin(T*1.25-k*.33)+.18*sin(T*.7+k*.21);
  var p:vec3f; let L0=.44; let W0=.03; let s=v*2.-1.;
  let taper=1.-pow(abs(s),6.);
  if(ln<8u){ let an=TAU*f32(ln)/8.; p=vec3f(s*L0,W0*cos(an)*taper,W0*sin(an)*taper); w=.55; }
  else { let m=(f32(ln-8u)+.5)/30.*2.-1.; let an=TAU*v; let tp=1.-pow(abs(m),6.); p=vec3f(m*L0,W0*cos(an)*tp,W0*sin(an)*tp); w=.2+.5*bump(abs(m),.0,.12); }
  p=vec3f(p.x+sl,p.y+kk*.066,p.z+.1*sin(k*.24+T*.5));
  pos=vec3f(${RAFT.map(x => x.toFixed(3)).join(',')})+rotY(rotZ(p,.9+.12*sin(T*.3)),.55); w*=lit(pos);
`, { n: 1.6e6, strands: NR * 38, jitter: 1 })

// ciliate: an ellipsoid in a coat of 3000 oars, beating in metachronal waves. It crosses right in front of the lens.
const ciliate = form(`
  let g=f32(id)+.5; let N=f32(strands); let y=1.-2.*g/N; let an=g*2.39996; let rr=sqrt(1.-y*y);
  let nn=vec3f(y,rr*cos(an),rr*sin(an)); let E=vec3f(.62,.23,.2); let egg=1.+.25*nn.x;
  var p=nn*E*vec3f(1.,egg,egg); let nv=normalize(nn/E);
  let ph=fract(nn.x*3.2+atan2(nn.z,nn.y)/TAU*2.-T*2.1); let st=sin(TAU*ph); let ln=.1+.03*h.x;
  let dir=normalize(nv+vec3f(-1.,0.,0.)*(.25+.9*st)); 
  if(h.y<.62){ p+=ln*(nv*v+dir*v*v*.8)*.75; let fz=pow(1.-abs(dot(rotY(rotZ(rotX(nn,T*1.7),-.42),.3),vec3f(0.,0.,1.))),1.5); w=(.12+1.5*fz)*(1.-.5*v)*(.35+1.3*pow(.5+.5*st,2.)); }
  else { p=mix(p,p*.97+.012*gauss3(u),1.); let fz=pow(1.-abs(dot(rotY(rotZ(rotX(nn,T*1.7),-.42),.3),vec3f(0.,0.,1.))),2.5); w=.05+1.5*fz; if(h.z>.8){ p=vec3f((h.w-.5)*.8,.1*(h.x-.5)*2.,.1*(h.z-.9)*10.)+.05*onSphere(vec2f(u.x,u.y)); w=.8; } }
  p=rotX(p,T*1.7); p=p+vec3f(0.,.07*sin(T*2.2+p.x*2.5),0.);
  pos=P.beast.xyz+rotY(rotZ(p,-.42),.3); w*=min(lit(pos),4.);
`, { n: 2.6e6, strands: 3400 })

// radiolarian: pores are rings on a phyllotactic sphere, one open mouth, a crown and glass spines
const NP = 760, HC = `vec3f(0.,0.,${HEART.toFixed(2)})`
const shell = form(`
  let k=id%${NP}u; let ln=(id/${NP}u)%4u; let g=f32(k)+.5; let y=1.-2.*g/${NP}.; let an=g*2.399963;
  let rr=sqrt(1.-y*y); var d=vec3f(rr*cos(an),rr*sin(an),y);
  let B=basis(d); let t=TAU*v; let r0=1.82/sqrt(${NP}.);
  let hexa=1.+.05*cos(6.*t+k*0.);
  let lay=f32(ln); let rad=r0*(.93-.16*select(0.,1.,ln==1u)-.4*select(0.,1.,ln==3u))*hexa; let lift=1.-.045*select(0.,1.,ln==2u);
  let n1=normalize(d+(B[0]*cos(t)+B[1]*sin(t))*rad);
  let bre=1.+.012*sin(T*1.7+y*3.);
  let R=${SHELL}*lift*bre; pos=${HC}+rotZ(n1,T*.05)*R;
  let mouth=ss(.86,.9,n1.z);
  w=(select(1.,.4,ln>0u)-.25*select(0.,1.,ln==3u))*(1.-mouth)*(.62+.38*n1.z*1.)*P.shell;
  w*=clamp(4./max(project(pos).z,.3),0.,5.)*mix(1.,.25,ss(.2,-.9,n1.z));
`.replace('+.05*cos(6.*t+k*0.)', '+.05*cos(6.*t)'), { n: 7e6, strands: NP * 4 })
const spines = form(`
  let k=id/6u; let N=f32(strands/6u); let g=f32(k)+.5; let y=1.-2.*g/N; let an=g*2.399963; let rr=sqrt(1.-y*y); var d=vec3f(rr*cos(an),rr*sin(an),y);
  let crown=d.z>.84; if(crown){ let a2=TAU*h1(k*7u); d=normalize(vec3f(cos(a2)*.5,sin(a2)*.5,.866)); }
  let hh=h4(k,611u); let B=basis(d); let j=f32(id%6u); let L=(.55+1.1*hh.x*hh.x)*${SHELL}*.55; let th=TAU*j/6.+v*2.;
  let q0=(B[0]*cos(th)+B[1]*sin(th))*.05*pow(1.-v,1.4);
  let sway=(B[0]*sin(T*.8+hh.y*TAU)+B[1]*cos(T*.67+hh.z*TAU))*.06*v*v;
  pos=${HC}+rotZ(d*(${SHELL}+L*v)+q0+sway,T*.05);
  w=(.9*(1.-.75*v)+.8*bump(v,1.,.02))*P.shell*clamp(4./max(project(pos).z,.3),0.,4.)*mix(1.,.2,ss(.2,-.9,d.z));
`, { n: 2e6, strands: 220 * 6 })

// The nucleus IS the galaxy, wound up: the same points, coiled five times tighter inside a ball. P.unwind lets the coil go.
// A two-armed logarithmic spiral, theta = b ln r: gas broken by ridged noise in the frame of the arms, then 60 000 stars that keep their names
const galaxy = rotate(form(`
  let isS=h1(i+77u)<.4; let sid=i%60000u; var g=u; var k=vec4f(h1(i+3u),h1(i+5u),h1(i+7u),h1(i+11u)); if(isS){ g=h4(sid,701u); k=h4(sid,703u); }
  let R=1.9; var r=R*(.03+.97*pow(g.x,.85)); let om=.16/(.25+r); let arm=select(0.,PI,k.x<.5);
  let sp=gauss2(k.yz); let wide=select(.27,.5,isS); let off=sp.x*wide*(1.1-.35*r/R);
  let K=ss(0.,1.,sat(P.unwind*1.35-.35*r/R)); let U1=1.-K; let th=arm+(2.35+15.*U1*U1)*log(r/.12)+off*(1.+2.*U1)-(T-18.)*.26;
  let r1=mix(.62*pow(r/R,.55),r,K); 
  let sc=vec3f(log(r)*3.2,off*2.6+arm*4.,1.7); let knots=pow(max(0.,.5+1.1*fbm(sc*1.9+3.,4)),3.); let lane=1.-.85*bump(off,-.13,.07)*ss(.15,.5,r);
  let yb=sqrt(max(0.,.4-r1*r1))*sin((g.w-.5)*PI)*U1;
  pos=vec3f(r1*cos(th),yb+((.012+.05*exp(-r*4.))*sp.y+.02*(g.w-.5))*K,r1*sin(th))+U1*.15*curl(vec3f(r1*cos(th),yb,r1*sin(th))*3.2)+.03*noise3(vec3f(r*3.,off*4.,arm))*vec3f(1.,.3,1.);
  let fall=exp(-1.3*r)*ss(R*1.05,R*.6,r);
  w=select(mix(.35,3.6*(knots+.05)*lane*fall,K),(.1+16.*pow(g.z,24.))*(.25+fall),isS); size=select(1.2,.2+1.5*pow(g.z,24.),isS);
  w*=mix(.04+.36*pow(max(0.,1.-abs(noise(pos*4.5))*3.2),3.),1.,K);
  if(h1(i+991u)<.07*K){ let q0=pow(u.x,2.2)*.42; pos=onSphere(q)*vec3f(1.,.55,1.)*q0; w=.55; size=1.; }
`), [1.02, 0, .38])
const heart = warp(galaxy, `pos=pos+${HC}; w*=P.heart;`)

// ── water ────────────────────────────────────────────────────────────────────
// dust is a box that follows the lens: endless, and every grain keeps its own brightness and drift
const dust = (n, box, bright, per, salt) => form(`
  let bx=vec3f(${box.join(',')}); let dr=vec3f(.03,.045,.02)*T*(h.x-.5)*4.*(1.-P.space)+.06*curl(h.xyz*4.+T*.05)*(1.-P.space);
  let hh=h4(id,${salt}u); var p=fract(hh.xyz+(dr-P.eye.xyz*vec3f(1.,1.,1.))/bx)-.5; let edge=ss(.5,.4,abs(p.z));
  pos=p*bx+P.eye.xyz+vec3f(0.,0.,-bx.z*.47); 
  let m=.12+${bright}*pow(hh.w,9.); let z=max(project(pos).z,.2); w=m*edge*clamp(3./z,.4,2.)*ss(.15,.5,z)*(1.+.5*sin(T*(2.+4.*h.y)+h.z*TAU)*hh.w);
  size=.5+1.7*pow(hh.w,9.);
`, { n: n * per, strands: n })
const haze = field(`
  var s=0.; let j=h1(u32(xy.x)+u32(xy.y)*4099u);
  for(var i=0;i<7;i++){ let d=1.2+(f32(i)+j)*1.25; let p=ro+rd*d; let n=fbm(p*vec3f(.55,.5,.4)+vec3f(0.,-T*.05,T*.03)+.5*noise3(p*.35+T*.04),4); s+=pow(max(0.,n+.02),2.)*exp(-d*.12)*(.35+.65*ss(-.1,.35,noise(p*.3+9.))); }
  col=vec3f(s*.62*P.haze);`, { res: .25 })

export default scene({
  duration: D, fps: 30, format: '9:16', seed: 5, shutter: .6,
  wgsl: shared,
  params: {
    eye: f => path(eyeZ(f.t)),
    split: key([1.6, .06], [3.4, .55, 'inOut'], [5.2, 1.04, 'inOut'], [8, 1.35, 'out']),
    beast: f => { const e = path(eyeZ(f.t)), k = (f.t - 7) / 1.45; return [e[0] - .1 + k * 1.05, e[1] - .08 - k * .5, e[2] - 1.85 + 1.05 * k - .15 * k * k] },
    shell: key([6, 0], [9.5, .5], [12.5, 1], [14.2, 1], [15.4, .22], [18, .1]),
    heart: key([8.5, 0], [12, .8], [14, 1.05], [18, 1.05]),
    unwind: key([12.8, 0], [18, 1, 'out']),
    space: key([13.2, 0], [15, 1]),
    haze: f => (1 - .72 * smooth(13, 15, f.t)) * (.62 + .75 * breath(f.t)) * smooth(-.6, 1.6, f.t),
    release: f => f.hit('burst', .5),
  },
  camera: {
    eye: f => f.P.eye,
    target: f => { const z = f.P.eye[2] - 3, p = path(z), k = smooth(10.5, 13.5, f.t); return [lerp(p[0], 0, k), lerp(p[1], 0, k), z] },
    roll: f => .16 * Math.sin(f.t * .33) + .5 * smooth(12.5, 18, f.t),
    fov: key([0, 50], [12.5, 50], [14.4, 62], [18, 50]),
    aperture: key([0, .02], [2, .007], [5.6, .007], [6.3, .015], [7, .017], [8, .017], [9, .008], [13, .012], [15.5, .004]),
    focus: key([0, 1.6], [2.2, 3], [6, 3], [6.8, 3.4], [9, 3.2], [11.5, 4.2], [14.4, 3], [18, 2.9]),
  },
  look: { exposure: f => 1.05 + .22 * breath(f.t) + .25 * f.P.release, grain: .22, vignette: .35, fg: [.95, 1, .985], bg: [.004, .008, .009] },
  layers: [
    physarum({ n: 1.4e6, size: 1080, prewarm: 2, speed: .05, reach: .016, spread: .6, turn: .55, decay: .9, opacity: key([0, 1], [9, .8], [12.5, 0]),
      init: 'pos=(u.xy*2.-1.)*E; a=u.z*TAU;',
      show: `let p=uv*(.8-.018*T)+P.eye.xy*.15; let m=pow(ss(-.05,.5,noise(vec3f(p*1.1+3.,T*.04))),1.5); let g=max(0.,at(p).x-.5); let b=at(p+.006).x+at(p-.006).x; col=vec3f((.05*g/(1.+.25*g)+.008*b)*m);` }),
    haze,
    points(dust(52000, [7, 9, 13], 5, 40, 811), { gain: .11, jitter: 1 }),
    points(dust(900, [5, 7, 10], 9, 2600, 823), { gain: .12, jitter: 1 }),
    points(stems, { gain: .11, when: [0, 14.6], fade: .4 }),
    points(tufts, { gain: 1.3, when: [0, 14.6], fade: .4 }),
    points(spores, { gain: .3, when: [0, 14.6], fade: .4 }),
    points(swimmers, { gain: .12, when: [0, 14.6], fade: .4 }),
    points(cell, { gain: .16, when: [0, 9.4], fade: .4 }),
    points(spindle, { gain: .04, when: [0, 9.4], fade: .4 }),
    points(raft, { gain: .3, when: [6.6, 13], fade: 1.2 }),
    points(ciliate, { gain: .2, when: [4.9, 9.2], fade: .2 }),
    points(shell, { gain: 1, when: [6, 18] }),
    points(spines, { gain: .16, when: [6, 18] }),
    points(heart, { gain: .5, n: 5e6, when: [8.5, 18] }),
  ],
  post: [bloom({ strength: .55, radius: 200 })],
  audio: a => {
    a.root = 55
    a.drone({ at: 0, dur: 14.2, base: 55, ratios: [1, 2, 3, 4.5, 7.5], amp: t => .3 + .14 * breath(t), attack: 1.5, release: 1.2, rev: .5 })
    a.rumble({ at: 0, dur: D, amp: t => .2 + .3 * breath(t), hi: 95 })
    // breath: filtered air that opens and closes with the light
    a.noise({ at: 0, dur: 14.6, amp: t => .02 + .2 * breath(t) ** 2, lo: 120, hi: t => 260 + 900 * breath(t) ** 2, attack: .8, release: .8, rev: .6 })
    // bubbles: Minnaert resonances, always rising
    for (let i = 0; i < 46; i++) { const t = a.rand(.4, 14), f = a.rand(260, 900); a.tone({ at: t, dur: a.rand(.05, .13), f, glide: f * a.rand(1.5, 2.4), amp: a.rand(.03, .1), attack: .006, release: .05, pan: a.rand(-.8, .8), rev: .7, dly: .2 }) }
    BURSTS.forEach((t, i) => {
      a.pluck({ at: t, f: 220 * [1, 1.5, 1.125, 1.6875, 1.3333, 2][i], decay: 3, amp: .32, rev: .7, dly: .4, as: 'burst' })
      a.shimmer({ at: t, dur: 1.6, amp: .1, density: 34, f: 880 * [1, 1.5, 1.125, 1.6875, 1.3333, 2][i], rev: .8 })
      a.sub({ at: t, dur: .7, f: 52, amp: .4 })
    })
    a.whoosh({ at: 5.7, dur: 2.7, apex: .45, hi: 900, amp: .42, angle: [180, 0] })
    a.riser({ at: 11.6, dur: 2.75, f0: 55, f1: 220, air: .7, amp: .32, rev: .5 })
    // inside: no water, no air — an open chord
    a.sub({ at: 14.4, dur: 3.4, f: 41.2, amp: .6 })
    a.pad({ at: 14.2, dur: 3.8, base: 82.4, ratios: [1, 1.5, 2, 2.25, 3, 3.75], amp: .6, attack: .7, release: 1.6, rev: .8 })
    a.shimmer({ at: 14.5, dur: 3.2, amp: .1, density: 16, f: 1318, rev: .9 })
    a.reverb({ mix: .7, decay: 4.5, size: 1.6 }); a.delay({ time: .45, feedback: .45, mix: .4 }); a.master({ fade: .8 })
  },
})
