# points
Turn forms into light: millions of samples, exact motion blur, depth of field. Write your own forms in WGSL.

`points(form, { n, gain, strands, color, size, jitter, shimmer, rgb, solid, occluded, fog, track, seed, …layer options })`
- `n` samples per frame (2e6 default; 700M/s on M1 Pro, so 20e6 is fine for finals). `gain` brightness, independent of n and resolution.
- `strands` split samples into N continuous curves. `jitter` 0 = regular (dotted/wire look), 1 = continuous. `size` soft radius (px).
- `solid: {thickness}` nearest samples win: opaque surfaces coloured by `col`. Later layers with `occluded:true` hide behind them.
- `track:true` + `name` publishes the on-screen box to `f.boxes[name]` for the HUD.

**Your own form** — a WGSL body:
```js
form(`
  let a = TAU*v*3.;                       // v: 0..1 along the strand
  pos = vec3f(cos(a), sin(a), v-.5) * (.6 + .1*h.x) + .05*curl(vec3f(a, T*.2, h.y));
  w = pow(1.-v, 2.);                      // light carried by this sample
`, { n: 3e6, strands: 400, fns: `fn helper()…`, data: Float32Array })
```
In scope: `i n` index/count · `f` i/n · `u` 4 randoms · `q` 2 quasi-randoms (even coverage) · `id v h` strand index / position / 4 per-strand randoms · `T` time · `P.*` params · `S` shutter · audio (`wav(t) smp(i) aLow/aMid/aHigh/aRms/aOnset(t) spec(x,t) feat(k,t)`) · `DATA[D0+j]`.
Write: `pos w col size`. Randoms are stable in time, so samples behave like persistent particles. For streaks use strands with `T - v*.05`.
`warp(form, body)` edits `pos w col size` of another form.

**WGSL prelude**: TAU PI PHI · h1 h4 hash2 hash3 gauss2 gauss3 onSphere inBall inDisc · sat remap ss(a,b,x) bump(x,c,w) smin smax · cs(a) rot(p2,a) rotX/Y/Z rotAxis basis(n) · cmul cdiv cexp clog cpow phasor(a,f,t) · noise noise3 fbm(p,oct) ridged curl worley · sdSphere sdBox sdTorus sdCapsule sdSeg sdCircle sdRect · project(p) camRay(xy) stageUV(xy).

**field(body, {fns, samples, inputs, res, data, …})** — colour per pixel. Scope: `uv` (stage units, short side ±1, y up) `xy ro rd T P`, `below(xy)` light underneath, `light(rgb)` a display colour → the light that shows exactly so, `tx_<layer>(xy)` for `inputs`, `DATA[D0+i]` for `data`. Write `col` and `a` (0 = pure light, 1 = opaque). `samples` for anti-alias, `res:.5` for soft volumetrics. Raymarch by defining `map(p)` in `fns`.

**Gotchas**: `i n id strands f v q u h` are taken in form bodies (call your normal `nn`). `hash2(p2)`/`hash3(p3)` return one number *from* a 2D/3D point. Camera in WGSL: eye `C.a.xyz`, right `C.b.xyz`, up `C.c.xyz`, forward `C.d.xyz`, focal `C.a.w`, stage px scale `C.e.z`. `solid` layers want `shutter ≤ .2` and enough samples (speckled = raise n). `basis(n)` flips near vertical: carry your own frame for swept curves. Concentrated shapes are brighter: retune `gain` when a form shrinks. Defocus (aperture) needs more samples.
macOS interrupts GPU work that runs too long: heavy per-sample loops × many samples → move per-frame work into params. `moon` resumes automatically, but it costs time.
