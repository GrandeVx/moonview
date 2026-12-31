# sim
Stateful GPU simulations: particles with trails, fluids, reaction-diffusion, waves, slime mould, score-based diffusion.

Common: `fns`, `vars:{x:Sig}` (read `V.x`), `read:['name']` → `tx_name(p)` on earlier sims. Scope: `T dt P V`, audio, `u` (fresh randoms) `rnd()`, `uv` stage units.
```js
particles({ n: 3e4, stagger: 3, prewarm: 3, trail: .7, gain: .5,          // trail: seconds or {len,every,taper} | false
  init: `pos=vec3f(0.,.7,0.); vel=vec3f(0.,-2.,0.)+.3*gauss3(u); life=1.+h.x;`,
  step: `acc += follow(vel, curlForce(pos,1.7,.4,.5), 2.); w = 1.-k;` })  // don't integrate: the engine does
```
init sees `id n h births goal`, writes `pos vel w life aux` (or pass a Form / `initFrom(form, body)`). step adds `age k acc cut`. draw sees `pos vel w v id h u life age k aux`, writes `pos w col size`.
`target: form|[forms]` → `goal`, `goals[k]`. `flow:'fluidName'` → `flow(pos)`. Helpers: attract vortex orbit drag curlForce follow springTo arrive bounce(&pos,&vel,y,e,f) wrapBox. `life=0.` rebirth, `life=-2.` dark for 2 s; after a teleport set `cut=true`.
```js
fluid({ name:'ink', buoyancy:2, emit:`add = vec4f(9.*exp(-dot(uv,uv)*200.));` })   // rgb light, a heat
```
force sees `uv vel ink curl`, writes `force|vel`; show sees `ink vel curl inkAt(p) velAt(p) below(xy)`, writes `col a`. Options: res vorticity viscosity dissipation friction iterations walls prewarm.
```js
grid({ size:512, init:`s=vec4f(u.x);`, step:`next = s + .2*lap;`, show:`col=vec3f(s.x);` })   // any PDE / automaton
```
step sees `s N(dx,dy) lap grad() uv st cell h`; show sees `s at(p) slope(p)`. Presets: `reactionDiffusion({feed,kill,seed,speed,shade:'relief'|'glow'|'lines'})` (feed/kill accept WGSL varying in space) · `waves({source:'push += …',medium:'c=…; damp=…',shade})` · `heat({source:'heat.x += …'})` · `physarum({n,reach,spread,turn,decay,speed,food:'food = …',init,step})`.
```js
diffuse({ to:[A,B], k:key([0,0],[2,1],[4,2]), trail:.12, gain:.14 })     // layer
points(warp(diffusion(A,{k:'P.k'}), `pos = rotY(pos,T);`))                 // form: composes with morph/warp
```
Exact score, precomputed trajectories: stateless and seekable; ~1.3 s and 117 MB per form at load; targets frozen at `at`.
Sims must be named and listed before their readers. `simRate` (60) should be a multiple of fps. Going back in time re-simulates from 0.
