# sequence
Films made of several scenes, with transitions rendered in WGSL.

```js
export default sequence([
  { scene: A, dur: 4 },
  { scene: B, dur: 5, trans: { kind: 'light', dur: .8 } },     // trans = how this shot arrives (overlaps the previous)
], { audio, hud, post, params, look, fps, format })
```
Kinds: cut fade dip flash invert zoom luma iris slide noise glitch radial light blur spin, or WGSL using `A(uv) B(uv) k p e` → `col`. Options: ease angle soft amount at color.
Scenes can be imported from other files. Shots' audio crossfades; a sequence-level `audio` replaces it and each shot hears its slice, so reactive params keep working.
Prefer `morph` inside one scene when shapes must truly become each other; prefer `sequence` when worlds change.
