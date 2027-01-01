# scene
The scene object: duration, params, camera, look, layers, post, audio, hud, cuts. Start here.

```js
import { scene, points, forms, key, bloom, split } from 'moonview'
export default scene({
  duration: 12, fps: 30, format: '9:16',      // 9:16 16:9 1:1 4:5 21:9 or WxH — write scenes that survive all of them
  seed: 1, shutter: .5,                         // fraction of a frame the shutter is open; exact motion blur
  params: { k: key([0,0],[3,1,'inOutCubic']), low: f => f.feat('low'), kick: f => f.hit('kick', .2) },
  camera: { yaw: f => f.t*.3, pitch: .2, dist: 3, fov: 36.87, roll: 0, zoom: 1, target:[0,0,0], ortho: 0, aperture: 0, focus: 3, shake: 0 },
  look: { exposure: 1, curve: 'film', gamma: 1, invert: 0, bg:[0,0,0], fg:[1,1,1], grain: .2, vignette: .2 },
  layers: [ points(forms.trefoil(), { gain: 1 }) ],
  post: [ bloom() ],
  audio: a => { a.kick(0) },                    // or { file:'track.mp3', add: a => … }
  stage: split(),                               // region [x,y,w,h] (fractions) the camera is centred on
  hud: (h, f) => h.minimal({ title: 'x = L[n], y = R[n]' }),
  cuts: [4],                                    // blur and feedback never cross a cut
  wgsl: `fn myfn(x:f32)->f32{ return x; }`,     // visible to every shader of the scene
})
```
**Signals.** Any animatable value is a number, an array, or `f => value`. f: `t n p dt dur P W H aspect portrait px audio boxes cuts`, `f.hit(event, decay)`, `f.feat(name)`, `f.at(t)`, `f.project([x,y,z])`.
Helpers: `key([t,v,ease?],…)` (values may be arrays) · `loop(period,sig)` · `pulses(times,decay)` · `gate(a,b,fadeIn,fadeOut)` · `wobble(x,seed)` · `rng(seed)` · `smooth lerp remap clamp`.
Eases: linear hold smooth smoother in out inOut in/out/inOut+Cubic|Quint|Expo inBack outBack outElastic spring, or a function.
**Params** are the bridge maths ↔ code: `P.k` in every WGSL body, `f.P.k` in JS. Later params may use earlier ones. Max 64, up to 4 components.
**Hidden layers** `hidden: true` with a `name`: the layer is computed, effects included, but not shown; others read it (`flashlight({by, inside})`, a field's `inputs`).
**Blob tracking** `blobs: { by, threshold, … }` on the scene: the engine looks at each finished picture, finds the spots, numbers them and follows them. In the HUD `f.blobs` = [{id, x, y, bx, by, w, h (design px), at (stage units), area, age, live, vx, vy (px/s), color, trail}], largest first; `h.blobs()` draws them.
`by: 'light'` (default) `'dark' 'motion' 'detail'` or a colour `[r,g,b]` · `threshold` (.5; motion .06, detail .12, colour .75) · `local: .08` compare with the surroundings · `min max` area as fractions · `count` 24 · `join` · `within: [[x,y],…]` only inside this outline (stage units, or f => outline) · `layer: 'name'` look at one layer only · `res` 270, 540–720 for small things · `smooth hold trail` seconds · `inside: [onebit()]` effects seen only through the boxes, `pad`. Exact in films; a still replays `memory` (.6 s), so its numbers may differ from the film. For a photograph or a clip that does not change, `blobsOf` is cheaper and exact everywhere.
**World**: right-handed, y up. At the default camera the short side of the frame is exactly -1..1 at the origin.
**Camera cuts**: `camera: shots([0, {yaw:0}], [2.5, {dist:1.2, pitch:1}])`. Explicit `eye:[x,y,z]` overrides orbit.
**Layers**: `points field group picture pictures particles fluid grid reactionDiffusion waves heat physarum diffuse`. Common options: `name opacity when:[a,b] fade (seconds, or [in,out]) blend:'add'|'over'|'screen'|'mul'|'max' post:[…]`. `group([layers], {post, opacity, when})` nests.
**Film**: join scenes with `sequence` (see `moon docs sequence`).
