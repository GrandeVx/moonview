# morph
Form algebra: transform shapes into each other and combine them. Everything returns a form, so it all nests.

**`morph([A,B,C…], { k:'P.k', mode, stagger, by, ease, amount, axis, turns, freq, to, fns })`** — k runs 0→N-1; exact at whole k.
Modes: `lerp` · `swirl` · `collapse` (to:'point'|'line') · `explode` · `flow` (default, curl-advected) · `diffuse` (through gaussian noise) · `spring` · `peel` (wave front) · `orbit` · `magnet` · or a WGSL body with `a b k u h f v` in scope writing `pos`.
`stagger` 0..1 spreads departure times, ordered by `by` (WGSL expr: `'f'`, `'u.x'`, `'a.pos.y*.5+.5'`, `'length(a.pos)'`; default noise patches).
**Real diffusion**: `diffusion(form,{k:'P.k'})` is a form; noise condenses into the shape along the exact probability-flow ODE (see `moon docs sim`).

- `repeat(form,count,body)` instances, `k kn kh` in scope · `union([forms],weights)` · `symmetry(form,'x'|'y'|'z'|n,{flip,axis})` · `reflection(form,{y,amount,rough,stretch,ripple})` wet floor
- `atTime(form,'T-…')` · `trail(form,{len,count,body})` echoes (`a` = age; count 0 = continuous smear). They rewind `T` only, never `P.*`: write echoed motion in terms of T.
- Warps: `twist(f,amt,axis) bend(f,amt) scale rotate translate noiseWarp(f,amt,{freq,speed,kind:'curl'|'noise'|'ridge'}) shatter(f,amt,{cells,spin}) slice(f,{count,axis,gap,shift,turn}) warp(f, body)`
- Sweeps: `along(curve,section,{r,rings,strands,twist}) skin(curve,{r,rings,lines,twist}) ribbon(curve,{width,twist,lines})` (curve must be driven by v: `curve()`, polyline, curve forms)
- Builders: `surface(body using a,b,{wire,fill,thick,closed})`, `curve(body using s,{strands,spread,twist})`

Gotchas: `points({strands})` on a composite overrides every child. Bodies cannot redeclare `i n id strands f v q u h`. Copies keep full brightness.
