// WGSL standard library, prepended to every MoonView shader.
export const PRELUDE = /* wgsl */ `
const PI = 3.14159265358979; const TAU = 6.28318530717959; const PHI = 1.61803398874989;
// ---- hashing / random -------------------------------------------------------
fn pcg(n:u32)->u32{ var x = n*747796405u+2891336453u; x = ((x>>((x>>28u)+4u))^x)*277803737u; return (x>>22u)^x; }
fn pcg4(a:vec4u)->vec4u{ var v = a*1664525u+1013904223u; v.x+=v.y*v.w; v.y+=v.z*v.x; v.z+=v.x*v.y; v.w+=v.y*v.z; v=v^(v>>vec4u(16u)); v.x+=v.y*v.w; v.y+=v.z*v.x; v.z+=v.x*v.y; v.w+=v.y*v.z; return v; }
fn h1(n:u32)->f32{ return f32(pcg(n))*2.3283064365e-10; }
fn h4(n:u32, salt:u32)->vec4f{ return vec4f(pcg4(vec4u(n, salt, n^0x9e3779b9u, 77u)))*2.3283064365e-10; }
fn hash2(p:vec2f)->f32{ return h1((bitcast<u32>(i32(floor(p.x)))*73856093u)^(bitcast<u32>(i32(floor(p.y)))*19349663u)); }
fn hash3(p:vec3f)->f32{ return h1((bitcast<u32>(i32(floor(p.x)))*73856093u)^(bitcast<u32>(i32(floor(p.y)))*19349663u)^(bitcast<u32>(i32(floor(p.z)))*83492791u)); }
/** unit gaussian pair from two uniforms */
fn gauss2(u:vec2f)->vec2f{ let r = sqrt(-2.*log(max(u.x,1e-7))); return r*vec2f(cos(TAU*u.y), sin(TAU*u.y)); }
fn gauss3(u:vec4f)->vec3f{ return vec3f(gauss2(u.xy), gauss2(u.zw).x); }
fn onSphere(u:vec2f)->vec3f{ let z = 1.-2.*u.x; let r = sqrt(max(0.,1.-z*z)); return vec3f(r*cos(TAU*u.y), z, r*sin(TAU*u.y)); }
fn inBall(u:vec3f)->vec3f{ return onSphere(u.xy)*pow(u.z,1./3.); }
fn inDisc(u:vec2f)->vec2f{ return sqrt(u.x)*vec2f(cos(TAU*u.y), sin(TAU*u.y)); }
// ---- shaping ------------------------------------------------------------------
fn sat(x:f32)->f32{ return clamp(x,0.,1.); }
fn remap(x:f32,a:f32,b:f32,c:f32,d:f32)->f32{ return c+(d-c)*clamp((x-a)/(b-a),0.,1.); }
fn ss(a:f32,b:f32,x:f32)->f32{ let k = clamp((x-a)/(b-a),0.,1.); return k*k*(3.-2.*k); }
fn bump(x:f32,c:f32,w:f32)->f32{ let d=(x-c)/w; return exp(-d*d); }
fn smin(a:f32,b:f32,k:f32)->f32{ let h = max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
fn smax(a:f32,b:f32,k:f32)->f32{ return -smin(-a,-b,k); }
// ---- linear algebra -------------------------------------------------------------
fn cs(a:f32)->vec2f{ return vec2f(cos(a), sin(a)); }
fn rot(p:vec2f,a:f32)->vec2f{ let c=cos(a); let s=sin(a); return vec2f(c*p.x-s*p.y, s*p.x+c*p.y); }
fn rotX(p:vec3f,a:f32)->vec3f{ let q=rot(p.yz,a); return vec3f(p.x,q.x,q.y); }
fn rotY(p:vec3f,a:f32)->vec3f{ let q=rot(p.xz,a); return vec3f(q.x,p.y,q.y); }
fn rotZ(p:vec3f,a:f32)->vec3f{ let q=rot(p.xy,a); return vec3f(q.x,q.y,p.z); }
fn rotAxis(p:vec3f,k:vec3f,a:f32)->vec3f{ let c=cos(a); return p*c+cross(k,p)*sin(a)+k*dot(k,p)*(1.-c); }
/** frame around a direction: returns mat3x3(tangent, bitangent, n) */
fn basis(n:vec3f)->mat3x3f{ let up = select(vec3f(0.,1.,0.),vec3f(1.,0.,0.),abs(n.y)>.95); let x=normalize(cross(up,n)); return mat3x3f(x,cross(n,x),n); }
// ---- complex numbers ------------------------------------------------------------
fn cmul(a:vec2f,b:vec2f)->vec2f{ return vec2f(a.x*b.x-a.y*b.y, a.x*b.y+a.y*b.x); }
fn cdiv(a:vec2f,b:vec2f)->vec2f{ return vec2f(dot(a,b), a.y*b.x-a.x*b.y)/max(dot(b,b),1e-12); }
fn cexp(a:vec2f)->vec2f{ return exp(a.x)*cs(a.y); }
fn clog(a:vec2f)->vec2f{ return vec2f(.5*log(max(dot(a,a),1e-20)), atan2(a.y,a.x)); }
fn cpow(a:vec2f,n:f32)->vec2f{ return pow(max(length(a),1e-12),n)*cs(n*atan2(a.y,a.x)); }
/** a·exp(i·2π·f·t) — one phasor */
fn phasor(a:f32,f:f32,t:f32)->vec2f{ return a*cs(TAU*fract(f*t)); }
// ---- noise ------------------------------------------------------------------------
fn _g3(c:vec3i)->vec3f{ let h=pcg4(vec4u(bitcast<vec3u>(c),1u)); return vec3f(h.xyz)*4.6566128731e-10-1.; }
/** gradient noise, ~-1..1 */
fn noise(p:vec3f)->f32{
  let i=vec3i(floor(p)); let f=p-floor(p); let u=f*f*f*(f*(f*6.-15.)+10.);
  let a=mix(dot(_g3(i),f),dot(_g3(i+vec3i(1,0,0)),f-vec3f(1.,0.,0.)),u.x);
  let b=mix(dot(_g3(i+vec3i(0,1,0)),f-vec3f(0.,1.,0.)),dot(_g3(i+vec3i(1,1,0)),f-vec3f(1.,1.,0.)),u.x);
  let c=mix(dot(_g3(i+vec3i(0,0,1)),f-vec3f(0.,0.,1.)),dot(_g3(i+vec3i(1,0,1)),f-vec3f(1.,0.,1.)),u.x);
  let d=mix(dot(_g3(i+vec3i(0,1,1)),f-vec3f(0.,1.,1.)),dot(_g3(i+vec3i(1,1,1)),f-vec3f(1.,1.,1.)),u.x);
  return mix(mix(a,b,u.y),mix(c,d,u.y),u.z);
}
fn noise3(p:vec3f)->vec3f{ return vec3f(noise(p),noise(p+vec3f(31.4,-17.7,9.2)),noise(p+vec3f(-11.9,41.3,-23.1))); }
fn fbm(p:vec3f,oct:i32)->f32{ var a=.5; var s=0.; var q=p; for(var i=0;i<oct;i++){ s+=a*noise(q); q=q*2.03+vec3f(17.1,3.7,-9.2); a*=.5; } return s; }
fn ridged(p:vec3f,oct:i32)->f32{ var a=.5; var s=0.; var q=p; for(var i=0;i<oct;i++){ let n=1.-abs(noise(q)); s+=a*n*n; q=q*2.07+vec3f(5.1,-13.7,7.2); a*=.5; } return s; }
/** divergence-free flow: the standard way to move smoke, dust, hair */
fn curl(p:vec3f)->vec3f{
  let e=.02; let dx=vec3f(e,0.,0.); let dy=vec3f(0.,e,0.); let dz=vec3f(0.,0.,e);
  let x0=noise3(p-dx); let x1=noise3(p+dx); let y0=noise3(p-dy); let y1=noise3(p+dy); let z0=noise3(p-dz); let z1=noise3(p+dz);
  return vec3f((y1.z-y0.z)-(z1.y-z0.y),(z1.x-z0.x)-(x1.z-x0.z),(x1.y-x0.y)-(y1.x-y0.x))/(2.*e);
}
/** cellular: x = distance to nearest seed, y = to second nearest, z = cell id 0..1 */
fn worley(p:vec3f)->vec3f{
  let c=floor(p); var d=vec2f(9.); var id=0.;
  for(var x=-1;x<2;x++){for(var y=-1;y<2;y++){for(var z=-1;z<2;z++){
    let g=c+vec3f(f32(x),f32(y),f32(z)); let h=vec3f(pcg4(vec4u(bitcast<vec3u>(vec3i(g)),5u)).xyz)*2.3283064365e-10;
    let r=length(g+h-p); if(r<d.x){d=vec2f(r,d.x);id=h.x;}else if(r<d.y){d.y=r;}
  }}} return vec3f(d,id);
}
// ---- signed distances ---------------------------------------------------------------
fn sdSphere(p:vec3f,r:f32)->f32{ return length(p)-r; }
fn sdBox(p:vec3f,b:vec3f)->f32{ let q=abs(p)-b; return length(max(q,vec3f(0.)))+min(max(q.x,max(q.y,q.z)),0.); }
fn sdTorus(p:vec3f,R:f32,r:f32)->f32{ return length(vec2f(length(p.xz)-R,p.y))-r; }
fn sdCapsule(p:vec3f,a:vec3f,b:vec3f,r:f32)->f32{ let pa=p-a; let ba=b-a; return length(pa-ba*sat(dot(pa,ba)/dot(ba,ba)))-r; }
fn sdSeg(p:vec2f,a:vec2f,b:vec2f)->f32{ let pa=p-a; let ba=b-a; return length(pa-ba*sat(dot(pa,ba)/dot(ba,ba))); }
fn sdCircle(p:vec2f,r:f32)->f32{ return length(p)-r; }
fn sdRect(p:vec2f,b:vec2f)->f32{ let q=abs(p)-b; return length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.); }
`
