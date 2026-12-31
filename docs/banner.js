// The picture on top of the README: a chord runs in from the left and winds itself into the moon.
// moon still docs/banner.js -t .5 -q 4 -o banner.png
import { scene, form, points, bloom } from 'moonview'

const C = [1.32, .02], R = .68
// the moon's face: craters as rings of raised light, maria as slow noise
const relief = `
fn crater(p:vec3f, k:f32, s:f32)->f32{ let g=floor(p*k); var o=0.;
  for(var x=-1;x<=1;x++){ for(var y=-1;y<=1;y++){ for(var z=-1;z<=1;z++){
    let c=g+vec3f(f32(x),f32(y),f32(z)); let r=vec3f(hash3(c+s),hash3(c+s+17.),hash3(c+s+41.)); let d=length(p*k-c-r); let q=.12+.34*r.x*r.x; let e=d/q;
    o+=(ss(.0,1.,e)*(1.-ss(1.,1.5,e))*1.2-(1.-ss(.55,1.,e))*.7)*q; } } } return o/k; }
fn land(p:vec3f)->f32{ return crater(p,2.6,1.)*.55+crater(p,7.,5.)*.9+crater(p,15.,9.)*.8+.02*fbm(p*5.,4); }`
const moon = form(`
  let n0=onSphere(q); let e=.006; let h0=land(n0);
  let b=basis(n0); let gx=(land(normalize(n0+b[0]*e))-h0)/e; let gy=(land(normalize(n0+b[1]*e))-h0)/e;
  let nn=normalize(n0-.62*(b[0]*gx+b[1]*gy)); let L=normalize(vec3f(-.80,.30,.16));
  let maria=.55+.45*ss(-.12,.2,fbm(n0*1.7+3.,4));
  pos=n0*${R}*(1.+.06*h0)+vec3f(${C[0]},${C[1]},0.);
  w=pow(max(dot(nn,L),0.),.8)*maria*ss(-.04,.12,dot(n0,L))*step(0.,n0.z+.12)*1.5+.004; size=1.;`, { n: 26e6, fns: relief })

// z = sum a exp(±2 pi i f t): time runs along x, and the envelope is the moon's own profile
const chord = form(`
  let x=mix(-2.75,${C[0] + R},v); let d=(x-${C[0]})/${R};
  let ball=${R}*sqrt(max(0.,1.-d*d)); let k=ss(-2.75,.55,x);
  let ph=h.x*TAU; let t=x*1.05;
  let sp=(h.x-.5); let far=1.-ss(-1.2,.6,x)*.35;
  let z=phasor(1.,2.,t+.13*sp)*.55+phasor(.62,-3.,t+.10*sp)*.5+phasor(.3,5.,t-.06*sp)*.35;
  let wave=(rot(z,1.1*sp)*(.16+.30*k*k)+vec2f(.16*sp*sin(x*1.3+1.),.3*sp))*far*(1.+.5*sp*sin(x*.9));
  let on=ss(-1.35,-.82,d); let a=ph+x*2.4; let c=cs(a)*ball*1.012;
  let yz=mix(wave,c,on);
  pos=vec3f(x,${C[1]}+yz.x,yz.y);
  w=(.12+.88*pow(h.z,5.))*ss(0.,.45,v)*mix(1.,.10,on)*(1.-ss(.55,.8,v)); size=.8;`, { n: 12e6, strands: 260 })

const stars = form(`let far=length((h.xy-.5)*vec2f(5.4,2.2)-vec2f(${C[0]},${C[1]})); pos=vec3f((h.xy-.5)*vec2f(5.4,2.2),-1.); w=pow(h.z,16.)*step(.70,far)*select(1.,0.,pos.y<-.42&&pos.y>-.74&&(pos.x<-1.4||pos.x>1.6)); size=1.+1.3*pow(h.w,8.);`, { n: 2e5, strands: 1100 })

export default scene({
  duration: 1, format: '2400x960', shutter: 0,
  camera: { ortho: 1 },
  look: { exposure: 1, curve: 'film', grain: .08, vignette: .12 },
  layers: [points(stars, { gain: .3, name: 'stars' }), points(chord, { gain: .42, name: 'chord' }), points(moon, { gain: .8, name: 'moon' })],
  post: [bloom({ strength: .3 })],
  hud: h => { h.text('MoonView', 100, 846, { size: 84, weight: 300 }); h.text('mathematics in, moving light out', 104, 896, { size: 27, alpha: .56 }); h.text('z = sum a exp(2 pi i f t)', h.W - 104, 896, { size: 27, alpha: .56, align: 'right' }) },
})
