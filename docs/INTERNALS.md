# MoonView internals — the contract every module follows

MoonView turns mathematics into moving light. One TypeScript core (`src/core`, no Node/browser imports, no build step,
erasable TS syntax only, imports with `.ts` extension) runs on two hosts: Node + native Dawn (`src/node`) and the browser (`src/ui`).
**The model is the first user.** Everything must be reachable from a scene file and the `moon` CLI, deterministic, seekable, headless.

## Ideas
- **Scene** = plain JS object (`scene({...})`). Read `src/core/types.ts` first — it is the API.
- **Signal** = number | array | `(f: Frame) => value`. Always evaluate with `ev(sig, f)`. `key()`, `pulses()`, `gate()` in `signal.ts`.
- **Params**: `params:{k: signal}` → `f.P.k` in JS, `P.k` in all WGSL. They are interpolated across the shutter, so motion blur is automatic.
- **Form** (`form.ts`) = a function sample→point, WGSL body. Forms compose (`warp`, `morph`, …) because a form is only `{emit(g:Gen): fnName}`.
- **points(form)** (`points.ts`) = energy accumulator: bilinear atomic splat into fixed-point HDR. Stochastic shutter, DOF, softness. ~700M samples/s on M1 Pro.
- **field(body)** (`field.ts`) = per-pixel colour; `below(xy)` reads what's underneath.
- **LayerDef / LayerRT, PostDef / PostRT** (`types.ts`) = the extension points. A def is a plain object with `create(ctx)`; no registry.

## Every shader gets (group 0, see `gpu.ts` COMMON + `wgsl/prelude.ts`)
`G` globals (res = W,H,px,aspect · time = open,close,dt,dur · misc = frame,seed,fps,nAudio), `T` time, `P` params, `C` camera, `begin(s)` (call once at the start of
main/fs to load T,P,C at shutter fraction s), `project(p)`, `camRay(xy)`, `stageUV(xy)`, audio `wav(t)`, `smp(i)`, `feat(k,t)`, `aLow/aMid/aHigh/aRms/aOnset(t)`, `spec(x,t)`, `DATA`, samplers `LIN`, `REP`,
and the maths prelude (hash, gauss, noise, fbm, curl, worley, rot*, complex numbers, SDFs…).

## Making GPU programs
`ctx.gpu.compute(label, binds, code)` / `ctx.gpu.raster(label, binds, code, format?, blend?)`; binds `{name, as}` with as =
`uniform:T | read:T | rw:T | tex | utex | store:rgba16float` generate the `@group(1)` declarations. Raster code defines `fn fs(xy:vec2f, uv:vec2f)->vec4f` (uv 0..1, y down).
Wrap any user-written WGSL in `src('label', body)` so compile errors point to the user's line.
Record into `ctx.enc`. `gpu.write` (queue.writeBuffer) takes effect before the *next submit*: never write the same uniform twice for two dispatches in one encoder (use several buffers, or `ctx.flush()`).
Sizes in design px (short side = 1080) must be multiplied by `ctx.px`. Things must look the same at `--scale 0.5` and `1`, in 9:16 and 16:9.

## Long computations
`ctx.host.cache` (optional: get/put bytes by key) remembers them: Node keeps files in `.moon/cache` (`src/node/cache.ts`), the browser asks the server for the same files. The key is the hash of everything the result
depends on, shader text included, so nothing is ever invalidated (`keyOf` in `sim/diffuse.ts`). Fresh and remembered results must go through the same encoding, or a film would change the second time.

## Files from outside
`media()` (`src/core/media.ts`) asks `globalThis.moonMedia` for bytes and for what is known about them, so it works at the top of a scene, before there is an engine. Two hosts: `src/node/media.ts`, and `src/ui/host.ts` through the server (`media-info`, `media`). A video arrives as numbered jpegs in one block: any frame, any order. What `moon look` finds (`src/node/look.ts`) is kept in `.look/` beside the file; depth is a png of two bytes, red·256 + green. The cut-out is a grey png, for a video a pack of grey jpegs (`.cut.pack`) with its own rate and start: `cutAt(n)` matches them by time.
`placed()` is the one place that decides where a picture lies: `picture`, `placeOf` and `forms.photo` must agree with it. Pictures are drawn through the inverse of the look (`ctx.look(f)`), so on screen they are themselves. `display` posts on a layer are wrapped the same way (`onLayer` in `post/kit.ts`).

## Cutting
`src/node/montage.ts` edits the source of a film: it finds the shots in the syntax tree and rewrites only them. `moon cut` and the studio (`src/ui/montage.ts`) are two faces of its `edit(source, op)`.

`src/node/pack.ts` + `pack.html`: `moon pack`, films with a page of their own (data and fonts written inside it, works from `file://`), zipped without compression.

## Effects that remember
A post or a layer that depends on the past declares `memory` (seconds, or a function of t): `still(t)` plays that much before drawing, so stills match films. Clocks inside must compare with the previous time *before* moving on (`post/mosh.ts`). `blobs.ts` is the only place where the frame comes back to the CPU between posts and HUD: a copy of `res` px, awaited, one frame at a time.
Error diffusion (`dither`) is sequential by nature: it runs as a wavefront, each row two dots behind the one above, inside one workgroup of 256 rows.

## Colour pipeline
layers → scene-linear HDR (`rgba16float`, premultiplied alpha) → `hdr` posts → look (exposure, curve, bg/fg, grain) → `display` posts → HUD → `final` posts → 8 bit + dither.
WGSL reserved words bite: don't name things `ref, target, from, sample, filter, mod, active, final, buffer, texture, common, set`…  No `%` precision tricks with big floats. `*` mixed with `^`/`|` needs parentheses.

## World
Right-handed, y up. Default camera at distance 3: the short side of the frame spans exactly -1..1 at the origin.

## Working
`src/node/home.ts` is the instance (user data, `~/MoonView`); nothing the user makes is written in this repository. To work on the gallery itself use `--home .` (scenes and `out/` of the repo) or a path (`scenes/iris.js`).
`npx tsc --noEmit` must stay clean. `./bin/moon.mjs still|sheet|strip|render|check <scene>`; look at the PNGs with your own eyes. Several agents share this tree: only edit files you own;
scratch scenes go in `scenes/_scratch-<yourmodule>*.js` and must be deleted at the end. Don't commit.
Style: dense, clear, small. JSDoc on every public option (it is the documentation the model reads). No new dependencies.

## The npm package
Node does not run TypeScript inside `node_modules`, so what is published is a copy of the repository made by `scripts/npm.mjs`: types blanked out (same lines and columns), `.ts` → `.js`, README images left out. The pictures of the demos are not in it either: `media/gallery.json` lists them with their sizes and checksums, and `findMedia` (`src/node/media.ts`) downloads one from the tag `v<version>` on GitHub, into `<instance>/.moon/gallery`, the first time a scene asks. `MOON_GALLERY=<url>` takes them from elsewhere.
To publish: raise `version`, commit, `git tag v<version>`, push both, `npm run package`, `npm publish out/npm`. The root `package.json` stays `private` so that the TypeScript copy is never published by mistake.
