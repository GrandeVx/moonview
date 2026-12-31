export const LOOK_WGSL = /* wgsl */ `
fn curve(x:vec3f,k:f32)->vec3f{ if(k<.5){return 1.-exp(-x);} if(k<1.5){return log2(1.+x*255.)/8.;} return x; }
fn fs(xy:vec2f,uv:vec2f)->vec4f{ begin(0.);
  var y=clamp(curve(max(textureLoad(t,vec2i(xy),0).rgb,vec3f(0.))*L[0].x,L[1].x),vec3f(0.),vec3f(1.)); y=pow(y,vec3f(L[0].y));
  let q=(uv-.5)*vec2f(min(1.,G.res.x/G.res.y),min(1.,G.res.y/G.res.x))*2.; y*=1.-L[1].y*smoothstep(.35,1.5,length(q));
  let n=h4(u32(xy.x)+u32(xy.y)*8192u,u32(G.misc.x)*31u); let l=dot(y,vec3f(.333)); y+=(n.x+n.y-1.)*L[0].w*.12*(.25+sqrt(l*(1.-l)+1e-4)*1.5);
  y=clamp(y,vec3f(0.),vec3f(1.));
  return vec4f(mix(mix(L[2].rgb,L[3].rgb,y),mix(L[3].rgb,L[2].rgb,y),L[0].z),1.); }`
