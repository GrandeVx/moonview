// ink becomes an eye, the eye becomes a black hole
import { scene, points, form, field, key, bloom, split, smooth, clamp, lerp } from 'moonview'

// One world, one number: light = sky^night.
// night 0 is white paper, 1 weather, 7 deep space.
const world = `
  // eyelids: two parabolas that share their corners
  fn lid(x:f32, side:f32)->f32{
    let k = max(0., 1.-x*x);
    let h = select(.235, .285+.07*x, side>0.);
    return side*h*P.lids*k*(1.+.35*k*(1.-k)) + .05*x*P.lid;
  }
  // everything turns with the camera
  fn world(p:vec2f)->vec3f{ return vec3f(rot(p,P.roll), 0.); }
  // a brush running out of ink
  fn dry(a:f32, b:f32, wet:f32)->f32{
    let n = noise(vec3f(a*34.,b*2.2,1.))
      +.7*noise(vec3f(a*150.,b*5.,7.));
    return ss(-.05,.17,1.5*n+wet);
  }
  // a speck of dust, or a star
  fn grain(h:vec4f)->vec2f{
    let p = vec2f((h.x-.5)*3.1, (h.y-.5)*3.1);
    return p + .03*cs(TAU*(T/18.+h.z)) + .02*cs(TAU*(2.*T/18.+h.w));
  }`

// dust: the same grains are spatter, then stars
const dust = form(`
  let a = TAU*h.w;
  let r = .0008+.0036*pow(h.z,7.);
  var p = grain(h);
  var c = cos(a); let s = sin(a);
  // some of it falls on the stroke and stays along the lids
  let k = ss(0.,1.,P.gather*1.7-.7*(c*.5+.5))*step(.38,fract(h.z*17.));
  let far = abs(gauss2(h.xy).x)*.085+.012;
  c = c*(.55+.4*h.x)+.09*gauss2(h.zy).x;
  var e = vec2f(c*.92, sign(s)*far*(1.1-.5*min(1.,c*c)));
  e.y += lid(c, sign(s))*P.lid;
  e = mix(e, rot(vec2f(c,s*.6)*(.55+.5*h.y), P.turn*(1.+h.x)), P.orbit);
  p = mix(p, e, k);
  let b = inDisc(u.xy);
  pos = world(p + r*b*(1.+.45*noise(vec3f(b*2.,h.x*99.))));
  w = r*r*1e5;`, { strands: 5000 })

// the brush: every bristle is a closed orbit
//@ 1.4
const brush = form(`
  let a = TAU*v; let x = cos(a); let s = sin(a);
  let g = floor(h.w*9.); let k = h4(u32(g),3u);
  let c = h.x-.5;
  // seen edge-on, an orbit is a line: a brush stroke
  let press = .08+.045*bump(x,-.72,.3)-.045*ss(.0,.9,x);
  let tip = .09*noise(vec3f(c*9.,3.,1.))
     +.07*noise(vec3f(c*60.,8.,1.))+.12*h.y*step(0.,x);
  let line = vec2f(x*(.76+tip), .05*sin(x*2.4)+c*2.*press);
  // tilt it: a ring. pinch it: an eyelid
  let R = .5+.36*k.x+.05*h.x;
  let ring = rot(vec2f(x, s*(.25+.6*k.y))*R, k.z*TAU+P.turn*(1.+k.w));
  let up = sign(s); let fat = select(.03+.02*x,.12+.05*x,up>0.);
  let bow = max(0.,1.-x*x);
  var eye = vec2f(x*(.8+.07*h.y*h.y), lid(x,up));
  eye.y += up*fat*pow(h.x,1.7)*pow(bow,.75);  // sharp inside
  eye += vec2f(.1,.08)*h.y*h.y*ss(.7,1.,x);
  let crease = step(.93,h.z)*step(0.,s);
  eye.y += crease*(.085+.02*x);
  var p = mix(mix(line, ring, P.orbit), eye, P.lid);
  let k1 = ss(0.,1.,P.gather*1.7-.7*(x*.5+.5));
  p = mix(grain(h4(id,9u)), p, k1);
  p += .006*noise(vec3f(x*3.+g,h.x*4.,T*.3));
  pos = world(p);
  let ends = .5*x*x*x*x;
  let stroke = (1.-P.orbit)*(1.-P.lid);
  let fly = .85*ss(-.5,1.,x)*stroke;  // flying white
  w = k1*k1*dry(h.x+g, x+up*3., P.wet-ends-fly-crease*.25
    -P.lid*(.22*step(s,0.)*(1.-x)+.12*step(.5,h.x)));
  w *= mix(1.,.8,max(stroke,P.lid));
  let bristle = noise(vec3f((h.x+g)*70.,x*.8,3.));
  w *= (.2+2.6*ss(-.35,.45,bristle))*(.6+.8*h.y);
  size = select(.7, 34., u.z<.08);`, { strands: 1500 })

// the iris: fibres that gravity winds up
//@ 4.6
const iris = form(`
  let m = floor(h.x*70.); let k = h4(u32(m),5u);
  let tuft = (m+.2+.6*k.x)/70.;
  var a = TAU*(mix(h.x,tuft,(.3+.5*k.y)*v)+.006*h.y);
  let far = mix(.25+.06*k.z+.08*h.z, P.pupil*1.05, P.fall);
  let r = mix(P.pupil*.97, far, v*(.35+.65*h.w)*P.bloom);
  a += .09*noise(vec3f(cs(a)*4.,r*11.+h.y*.4));
  a += P.swirl*log(.36/r) + .25*P.swirl;  // frame dragging
  let p = r*cs(a);
  pos = world(p);
  let open = ss(-.01,.012,lid(p.x/.82,1.)-p.y)*ss(-.01,.012,p.y-lid(p.x/.82,-1.));
  w = mix(open,1.,P.fall)*P.fib*pow(1.-v,.5)*2.4*h.y*h.y;
  w *= .3+.7*ss(.0,.3,v)+.5*bump(v,.62,.12);
  size = select(.6, 14., u.z<.05);`, { strands: 3200 })

// the hole: light follows Schwarzschild geodesics
//@ 8.6
const space = `
  // clouds; at night, a nebula
  fn sky(d:vec3f)->f32{
    let q = d*2.6+vec3f(0.,0.,T*.02);
    let m = noise3(q*1.3)*.8;
    let f = fbm(q*vec3f(1.2,2.1,1.2)+m,6);
    let vein = pow(1.-abs(noise(q*3.+m*2.6+f)),9.)*ss(.0,.45,noise(q*1.1+4.));
    return clamp(.66+.85*f+.34*vein*(.6+fbm(q*9.,3)), .12, 1.);
  }
  fn stars(d:vec3f)->f32{
    let g = d*70.; let c = floor(g);
    let k = h4(u32(i32(c.x)+500)+u32(i32(c.y)+500)*1000u, u32(i32(c.z)+500));
    let o = length(cross(c+.25+.5*k.xyz-g,d));
    return step(.93,k.w)*exp(-o*o*300.)*(k.x*k.x*3.+.3);
  }
  // Kepler shears the ink
  fn plasma(r:f32, phi:f32)->f32{
    let a = phi - P.spin*pow(3./r,1.5);
    let c = cs(a); var s = 0.; var g = .5;
    for(var i=0;i<6;i++){
      let k = f32(1<<u32(i));
      s += g*noise(vec3f(r*1.7*k*(1.+.25*k/(k+2.)), c*(1.1+r*.16)*k));
      g *= .68;
    }
    return s;
  }`
const hole = field(`
  let q = rot(uv,-P.roll);
  let n = ss(.6,3.2,P.night)*ss(P.dawn*3.8-2.,P.dawn*3.8,length(uv));
  // the pupil IS the shadow: 3√3/2 radii wide, seen from D
  let D = P.far; let sa = 2.598*sqrt(1.-1./D)/D;
  let zoom = sa/sqrt(1.-sa*sa)/max(P.pupil,1e-4);
  let rd0 = normalize(vec3f(q*zoom,-1.));
  let N = vec3f(0.,cos(P.tilt),sin(P.tilt));
  let X = vec3f(1.,0.,0.); let Z = cross(X,N);
  var p = vec3f(0.,0.,D); var v = rd0;
  let hh = dot(cross(p,v),cross(p,v));
  var through = 1.; var light = 0.; var haze = 0.;
  var y = dot(p,N); var hits = 0; var fell = 0.;
  if(length(q)<P.pupil*40.){
  for(var i=0;i<220;i++){
    let r = length(p);
    if(r<1.){ fell=1.; break; }
    if(r>D*1.6 && dot(p,v)>0.){ break; }
    let dt = r*mix(.05,.09,ss(2.,9.,r));
    //@ 11
    // d²x/dλ² = -3/2 h² x / r⁵
    v += -1.5*hh*p/pow(r,5.)*dt;
    let o = p; p += v*dt;
    let y1 = dot(p,N);
    haze += through*dt*exp(-abs(y1)/(.05*r))*exp(-.33*r)*ss(2.2,4.,r);
    if(y*y1<0.){
      let c = mix(o,p,y/(y-y1)); let R = length(c);
      let edge = ss(2.55,3.1,R)*(1.-ss(P.disc*13.-4.,P.disc*13.,R+2.*noise(c*.7)));
      if(edge>0.){
        let phi = atan2(dot(c,Z),dot(c,X));
        let k = plasma(R,phi);
        let body = edge*ss(-.42,.5,k+.35*exp(-.2*(R-3.)));
        //@ 13
        // Doppler beaming and gravitational redshift
        let u = normalize(cross(N,c))*sqrt(.5/(R-1.));
        let shift = sqrt(1.-1.5/R)/(1.+dot(u,normalize(v))*.8);
        let heat = 9.*pow(3./R,1.9)*pow(shift,3.);
        let streak = pow(ss(-.3,.6,k),1.6);
        light += through*body*heat*(.08+2.6*streak);
        through *= exp(-body*mix(2.6,3.4,exp(-.2*(R-3.))));
      }
      hits++;
    }
    y = y1;
  }}
  // whatever escapes sees the sky from its new direction
  let rd1 = normalize(v); let ax = cross(rd0,rd1); let sn = length(ax);
  var d = normalize(vec3f(q*.42,-1.));
  if(sn>1e-5){ d = rotAxis(d,ax/sn,P.mass*atan2(sn,dot(rd0,rd1))); }
  let s = sky(d);
  let fibre = .012*noise(vec3f(uv*vec2f(60.,210.),3.))+.01*noise(vec3f(uv*330.,1.));
  var g = pow(s, P.night*mix(1.,n,step(.001,P.dawn)));
  let seen = step(q.y,lid(q.x/.8,1.))*step(lid(q.x/.8,-1.),q.y);
  fell *= max(seen,n);  // a blink hides it
  // the upper lid shades the eye
  let under = seen*exp(-(lid(q.x/.8,1.)-q.y)/.045);
  g *= 1.-.3*under*P.bloom*(1.-ss(0.,.7,P.night))*step(.01,P.lid);
  g = (g-(.012+fibre)*(1.-n)+stars(d)*n)*(1.-fell);
  //@ 15.2
  // all that is left: one star, and it is enough
  let l = length(q); let e = P.star;
  var shine = .00016/(l*l+.00004) + .012/(l+.03);
  shine += .35*exp(-abs(q.y)*420.-l*4.);
  shine += 3.*P.dawn*exp(-l*l/(.004+P.dawn*P.dawn*3.));
  let dim = 1.-.8*min(e,1.)*n;
  g = 1.-(1.-min(g,1.)*dim)*exp(-e*shine);
  // ink: a shadow by day, a light by night
  let bent = rot(d.xy/max(-d.z,.05)/.42,P.roll);
  let at = xy+(bent-uv)*vec2f(1.,-1.)*C.e.z;
  let ink = tx_brush(xy).r+tx_iris(xy).r;
  let mote = tx_dust(at).r*(1.-fell)*ss(.7,.85,-d.z);
  g = (g*exp(-mote*(1.-n)) + (1.-exp(-mote*n*.8)))*through;
  let glow = light*.42+haze*.55*P.disc;
  g += (1.-exp(-glow))*1.15*n;
  g = g*exp(-ink*(1.-n)) + (1.-exp(-ink*n*.045));
  // a gleam: paper the brush never touched
  let w0 = rot(q-vec2f(-.055,.065),-.5+P.swirl*.4);
  let gl = ss(.024,.013,length(w0*vec2f(1.,1.6)));
  g = mix(g,.96,gl*ss(.6,1.,P.bloom)*(1.-ss(.0,.8,P.night))*ss(.6,.8,P.lids));
  col = vec3f(g); a = 1.;`, { fns: space, samples: 4, inputs: ['dust', 'brush', 'iris'] })

const blink = f => 1 - .97 * Math.exp(-(((f.t - 7.15) / .11) ** 2))

export default scene({
  title: 'iris', duration: 18, fps: 30, format: '9:16', seed: 7, shutter: .5,
  stage: split('auto', .7),
  wgsl: world,
  params: {
    gather: key([.3, 0], [2.6, 1, 'inOut'], [8.6, 1], [11, 0, 'inOutCubic']),
    orbit: key([2.7, 0], [3.9, 1, 'inOutCubic'], [4.3, 1], [5.7, 0, 'inOutCubic']),
    turn: key([2.5, -.6], [5.8, 4.2, 'inOutCubic']),
    lid: key([4.1, 0], [5.8, 1, 'inOutCubic']),
    lids: f => blink(f) * key([4.1, .1], [6, 1, 'outBack'], [8.4, 1], [11, 2.6, 'inCubic'])(f),
    wet: key([0, .1], [2.6, .3], [4, .22], [5.8, .3], [8.6, .3], [10.6, -1.1, 'in']),
    pupil: f => (1 + .05 * f.feat('low')) * key([4.6, 0], [6, .14, 'outBack'], [7.2, .14], [7.9, .17], [10.5, .2], [14.5, .33, 'inOutCubic'], [15, .33], [15.7, 0, 'inCubic'])(f),
    bloom: key([4.6, .05], [6.2, 1, 'outCubic']),
    fib: key([4.6, 0], [5.2, 1], [10.3, 1], [12, 0]),
    mass: key([7.8, 0], [10.4, 1, 'inOutCubic']),
    swirl: key([7.6, 0], [12, 7, 'in']),
    fall: key([9.4, 0], [12, 1, 'inOutCubic']),
    night: key([7.7, 0], [9.2, 1, 'inOutCubic'], [11.4, 7, 'inOutCubic']),
    disc: key([8.2, .25], [11.4, 1.1, 'inOutCubic']),
    spin: f => 5 + Math.max(0, f.t - 8) * 1.3 + 14 * smooth(15, 15.7, f.t) ** 2,
    tilt: key([8, .12], [11, .16], [14.6, -.1, 'inOutCubic'], [15.6, 0]),
    far: key([8, 30], [11, 17], [14.4, 11.5, 'inOutCubic']),
    roll: key([4, 0], [5.8, -.1], [8, -.1], [14.8, .95, 'inOutCubic'], [17.5, Math.PI * 2, 'inOutCubic']),
    star: key([15.4, 0], [15.75, 1.8, 'outCubic'], [17.3, 1], [18, 0]),
    dawn: key([16.5, 0], [18, 1, 'inCubic']),
  },
  look: { curve: 'linear', bg: [.02, .02, .024], fg: [.985, .982, .972], grain: .12 },
  layers: [
    points(dust, { name: 'dust', n: 4e6, gain: .12 }),
    points(brush, { name: 'brush', n: 9e6, gain: .3 }),
    points(iris, { name: 'iris', n: 7e6, gain: .3 }),
    hole,
  ],
  post: [bloom({ strength: f => .35 * smooth(9.4, 11, f.t) * (1 - smooth(16.6, 17.6, f.t)), radius: 160, threshold: .8 })],
  audio: a => {
    a.reverb({ mix: .7, decay: 6, size: 1.6, damp: .6 })
    // dust: a dry room, a few specks
    for (let i = 0; i < 26; i++) a.tick(a.rand(.05, 2.8), a.rand(.01, .04), { f: a.rand(1400, 5200), rev: .5, ev: false })
    // breath: in to draw, out to turn, in to see
    const air = (at, dur, amp, lo, hi) => a.noise(at, dur, amp, { lo, hi, env: 'arc', rev: .5, ev: false })
    air(.6, 2.2, .1, 500, 3400); air(2.9, 2.6, .09, 160, 1100); air(5, 1.5, .06, 700, 4200)
    air(7.9, 2.6, .12, 90, 900); air(15, .72, .16, 300, 5200); air(16.6, 1.4, .07, 900, 6000)
    // one long D, opening with the lids
    a.drone({ base: 36.71, ratios: [1, 2, 3], at: .4, dur: 14.1, attack: 3, release: .06, amp: key([.4, .08], [6, .15], [9.6, .24], [13, .3], [14.3, .34]), spin: .03, breath: .25, rev: .35 })
    a.pad({ base: 146.8, ratios: [1, -1.5, 2.25], at: 4.6, dur: 5.4, attack: 1.8, release: 3, amp: .085, rev: .7, bright: .15 })
    a.sub(7.12, .7, .2, { f: 44, attack: .03, release: .5 })                    // the blink
    a.sub(8.3, 5.6, key([8.3, 0], [10.4, .5], [12, .3], [13.9, .12]), { f: key([8.3, 55], [10.6, 36.7]), attack: 1.4, release: 2.4 })  // night falls
    a.pad({ base: 73.4, ratios: [1, -1.2, 1.5, -2.667], at: 9.8, dur: 4.7, attack: 2.4, release: .06, amp: .13, rev: .6, bright: .25 })
    a.mute(14.52, .5)                                                           // nothing
    a.kick(15.7, .5, { f0: 120, f1: 30, decay: .8, punch: .1, rev: .6, as: 'collapse' })
    a.tone({ f: 1174.7, at: 15.7, dur: 2.2, attack: .02, release: 1.9, amp: .06, vib: .06, rev: .9 })
    a.tone({ f: 587.3, s: -1, at: 15.75, dur: 2, attack: .3, release: 1.6, amp: .05, rev: .9 })
    a.master({ peak: .8, fade: .25 })
  },
  hud: (h, f) => {
    const l = h.layout(), dusk = smooth(9.1, 10, f.t) - smooth(17.3, 17.95, f.t)
    const y = l.panel.y + l.panel.h * dusk, c = h.c
    const half = (a, b, fg, bg) => { if (b - a < .5) return; c.save(); c.beginPath(); c.rect(l.panel.x, a, l.panel.w, b - a); c.clip(); h.withInk(fg, bg, () => h.codeBelow({ speed: 5, live: false })); c.restore() }
    half(y, l.panel.y + l.panel.h, '#050506', '#f8f7f5')
    half(l.panel.y, y, '#fbfaf8', '#08080a')
  },
})
