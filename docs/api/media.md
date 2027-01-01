# media
Photographs, videos and 3D scans: laid by the eyes, black and white or not, turned one into the other, followed, made of light.

```js
import { scene, media, pictures } from 'moonview'
const david = await media('david-face.jpg'), man = await media('curly.jpg')      // at the top of the file, with await
export default scene({ duration: 4, layers: [
  pictures([man, { src: david, like: man }], { pin: 'eyes', at: [0, .2], size: .7, bw: 1, trans: 'wipe', soft: 0, k: f => f.t / 4 }),
] })
```
**Files** are looked for next to the scene, in `media/` of the instance, then among those that come with MoonView (`media/CREDITS.md`). Pictures jpg png webp avif · videos mp4 mov webm gif · scans stl ply obj glb.
`moon media` lists, `moon media add photo.jpg` copies in. `media(file, {size, fps, from, dur})`: `size` longest side kept (3000, videos 1280); videos: 30 fps, first 20 s, change with `fps from dur`.

**Looking** `moon look photo.jpg` finds faces (eyes nose mouth), depth, the subject, corners; in a video faces and points that move. Everything runs on this computer (the first time it fetches ~170 MB of open models and their runtime). It prints a picture of what it found: **look at it**.
`--eyes x,y,x,y` corrects the eyes (fractions of the picture, left one first; they stay when you look again) · `--mark hand=.3,.8` names any point · `--spots 80` · `--no-depth --no-cut` faster · videos: `--fps --from --dur`.
**Figures** `moon look clip.mp4 --figure` cuts the people out of every frame (about 3 frames a second; `--from --dur` for a stretch, `--within x0,y0,x1,y1` where to look when they are small); on a photograph or a painting it is the quick cut-out, plain `moon look` the slower and more exact one. Look at the picture it prints. Then `picture(clip, {cut: true})` is the figure alone, moving; in a field with `media: {s: clip}`, `cut_s(uv)` is 0..1. `clip.figure(t)` (seconds of the clip) → `{box:[x,y,w,h], center, area, deep, r}` in fractions: `deep` is the point farthest from the border and `r` its distance in widths: zoom there (`pin: clip.figure(t).deep`) and the figure fills the screen. A mask made by hand goes in `media/.look/<file>.cut.png`, white = figure.
Nothing found is needed for a plain picture. Without models: `--eyes` and `--mark` alone are enough to align two pictures.

**Placing** (every picture function): `pin` what stays put, `at` where (stage units), `size`, `zoom`, `angle`, `who` (which face).
- `pin: 'eyes' 'eyeL' 'eyeR' 'nose' 'mouth' 'face'`: `size` is the distance between the eyes and the head is straightened, so two pictures with the same shot have the same eyes. L and R as seen in the picture.
- `pin: 'hand'` a point of yours, `[x, y]` fractions · `pin: [[x,y],[x,y]]` two points, `size` = their distance: iris on iris, shoulders on shoulders.
- no pin: `fit: 'cover' | 'contain'`. With a pin nothing covers the frame for you: if a border shows, raise `size` or move `at`.

**picture(m, o)** · **pictures([a, {src: b, …own options}], {k, …})** `k` 0 → n-1 says which one. Each item may have its own shot, tone and arrival.
Arrival: `trans` fade iris wipe luma shade noise blocks lines depth, or WGSL writing `m` or `c` (in scope `a b k p at soft T P.*`) · `soft` `dir` `grain`. `wipe` stopped at k .5 is half and half.
Tone: `bw` 0..1 · `filter` glass before the lens: none red orange green blue or [r,g,b] (red turns skin to marble) · `like: other` same darks and lights as another picture, `likeness` · `contrast gain levels tint` · `cut: true` subject only (a video: after `moon look … --figure`) · `tilt: [x,y]` a glance around it, ±.03 · `feather`. WGSL: `warp` edits p, `shade` edits c. `world: true` lies on z = 0 under the camera.
Fast zooms blur by themselves. On screen a photograph is exactly itself, whatever the `look`.

**forms.photo(m, {pin at size angle who, by, relief, bw, filter, levels, cut, lines, dots, res})** the same picture made of samples, in the same place: `points(forms.photo(m, shot), {n: 6e6})`. `{rgb: true}` on points for its colours. `relief` lifts it by its depth, and it can turn, blow away, morph.
`morph([forms.photo(a, s), forms.photo(b, s)], {k:'P.k', mode:'lerp', stagger:0})` moves light: each sample keeps its share of brightness, the marble flows into the face like silk. `by:'area'` spreads evenly instead. Videos play inside it (`from speed`).
**forms.mesh(scan, {up:'z', light:[x,y,z], ambient, size, wire})** a scan lit by a lamp; `points(…, {solid:true})` makes it opaque.

**Knowing where things are** `const on = placeOf(m, shot, f)`: `on('nose')`, `on([x,y])` → stage units, `on.px(…)` → HUD, `on.box` face, `on.spots` [{id,at,px,k}] corners, or tracked points of this frame. HUD: `h.net(on.spots)`, `h.box([x0,y0,x1,y1],{label,corners})`. `m.marks.tracks` [{id, from, xy}] and `m.marks.frames` are plain data: use them in `audio` too (`scenes/herd.js`).
**A picture as numbers**: `const see = toneOf(m, shot, {soft})`, `see(x, y)` → brightness 0..1 at a place of the stage, `see.depth(x,y)`, `see.cut(x,y)`. Fill `data` of a form with it (lines that follow a face), or play it. The other way: `mediaFrom({width, height, data}, marks?)` makes a picture out of numbers.
**Spots in a picture or video** `const seen = await blobsOf(clip, {by:'dark', threshold, local, min, max, count, join, within: [[x,y],…] fractions, res})` found once, when the scene opens: `h.blobs(seen.on(f, shot))`; `seen.frames[n]` in fractions, `seen.labels` which spot each pixel belongs to: cut the figures out and set them going.
**In a field**: `field('col = light(pic_a(q, 0.).rgb); a = 1.;', {media: {a: photo}})` → `pic_<name>(uv 0..1 y down, blur)`; `light()` makes it come out as it is.
**Around it** (post): `palette` `mono` `insets` `stretch`, see `moon docs post`; put `palette` in the `post` of one layer to colour only that.

Recipes — eye to eye: mark `irisL irisR` on both, pin the pair, `trans:'iris'`, grow `size` into the pupil, let the next face come out of it with `pin:'eyeL'` and `zoom` (`scenes/marble.js`). Person and statue: same `eyes` shot, `bw:1`, `like`, wipe to the middle, wait on a beat, finish.
Real people: position, scale, crop, tone and light are fair; do not reshape a face or put it where it was not. Check the licence of what you bring in.
