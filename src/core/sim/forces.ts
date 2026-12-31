/** Force library, in scope of particles' init/step bodies. Forces are accelerations: `acc += …`. */
export const FORCES = /* wgsl */ `
/** gravity-like pull towards c (negative g repels), softened below radius soft */
fn attract(p:vec3f,c:vec3f,g:f32,soft:f32)->vec3f{ let d=c-p; let r=dot(d,d)+soft*soft; return d*g/(r*sqrt(r)); }
/** swirl around an axis through c; fades beyond radius */
fn vortex(p:vec3f,c:vec3f,axis:vec3f,g:f32,radius:f32)->vec3f{ let d=p-c; let e=d-axis*dot(d,axis); let r=length(e); return cross(axis,e)/max(r,1e-4)*g*exp(-r*r/(radius*radius)); }
/** pull + spin + friction that settles particles on circular orbits of the given radius at speed s (rad/s) */
fn orbit(p:vec3f,vel:vec3f,c:vec3f,axis:vec3f,radius:f32,s:f32,k:f32)->vec3f{ let d=p-c; let y=dot(d,axis); let e=d-axis*y; let r=max(length(e),1e-4); let n=e/r; return k*(cross(axis,n)*s*r-vel)+k*k*.25*(n*(radius-r)-axis*y)-n*s*s*r; }
fn drag(vel:vec3f,k:f32)->vec3f{ return -k*vel; }
/** turbulence: divergence-free noise. freq = eddies per unit, rate = how fast it boils */
fn curlForce(p:vec3f,freq:f32,rate:f32,amp:f32)->vec3f{ return curl(p*freq+vec3f(0.,0.,T*rate))*amp; }
/** steer the velocity towards a flow v (use it with curlForce(..) or flow(pos) as v) */
fn follow(vel:vec3f,v:vec3f,k:f32)->vec3f{ return (v-vel)*k; }
/** spring: hz oscillations per second, damp 1 = no overshoot, .3 = bouncy */
fn springTo(p:vec3f,vel:vec3f,goal:vec3f,hz:f32,damp:f32)->vec3f{ let w=TAU*hz; return (goal-p)*w*w-vel*2.*damp*w; }
/** steering: cruise at speed s, brake inside radius r, turn with sharpness k */
fn arrive(p:vec3f,vel:vec3f,goal:vec3f,s:f32,r:f32,k:f32)->vec3f{ let d=goal-p; let l=length(d); return (d/max(l,1e-5)*s*min(1.,l/r)-vel)*k; }
/** floor at height y: bounce(&pos,&vel,-1.,.5,.2) — e restitution, f friction */
fn bounce(p:ptr<function,vec3f>,v:ptr<function,vec3f>,y:f32,e:f32,f:f32){ if((*p).y<y&&(*v).y<0.){ (*p).y=2.*y-(*p).y; *v=vec3f((*v).x*(1.-f),-(*v).y*e,(*v).z*(1.-f)); } }
/** keep inside a box of half-size b by wrapping; returns true if it jumped (set cut=true) */
fn wrapBox(p:ptr<function,vec3f>,b:vec3f)->bool{ let q=*p; *p=q-2.*b*floor((q+b)/(2.*b)); return any(abs(*p-q)>b); }
`
