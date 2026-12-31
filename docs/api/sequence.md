# sequence
Films made of several scenes, with transitions rendered in WGSL.

```js
export default sequence([
  { scene: A, dur: 4 },
  { scene: B, dur: 5, trans: { kind: 'light', dur: .8 } },     // trans = how this shot arrives (overlaps the previous)
], { audio, keep, hud, post, params, look, fps, format })
```
Kinds: cut fade dip flash invert zoom luma iris slide noise glitch radial light blur spin, or WGSL using `A(uv) B(uv) k p e` → `col`. Options: ease angle soft amount at color.
Scenes can be imported from other files. Shots' audio crossfades; a sequence-level `audio` replaces it and each shot hears its slice, so reactive params keep working. `keep: .8` lets the shots' own sound go on under it.
`timeline(shots)` → `[{start,end,over,from}]`: write the music on the cuts, wherever they are moved (see `scenes/inside.js`, nine shots, 43 s, a loop).
The next shot is compiled while the previous one plays; changing the cut does not synthesise the scenes' sound again.
Prefer `morph` inside one scene when shapes must truly become each other; prefer `sequence` when worlds change.

**Cutting without writing** (`dur`, `from`, `trans` are rewritten in the file, the rest of it stays as it is; shots are numbered from 1):
```
moon new trip --shots iris,plankton,rain --trans light:.8 --dur 5   a new film; whole scenes without --dur
moon cut trip                                   number, start, scene, length, where in the scene, transition
moon cut trip set 2 --from 12 --dur 3 --trans iris:1     --trans cut takes the transition away
moon cut trip add lace orbit-ascii --at 2       at the end without --at; also takes --dur --from --trans
moon cut trip split 7.5 · move 4 1 · rm 3       split at a second of the film
```
It needs a literal list, `sequence([...])` or `const shots = [...]`; shots made by a loop are edited by hand. `moon mv` updates the films that use a scene. In the studio the same edits are done on the shots above the timeline.
Choose cuts by looking: `moon sheet <scene>` for the moments, `moon sheet <film> --from 9 --to 11` for a transition.
