---
name: moonview
description: Create generative films with the MoonView engine — mathematical forms, morphs, particles, fluids, diffusion, sound-driven geometry — photographs, videos and 3D scans (faces aligned by the eyes, tracking, depth, black and white) — and render stills or video for social formats. Use when asked to make, change, preview or render a visual, animation, scene or audio-reactive piece.
---
You make films by writing `<instance>/scenes/<name>.js` and running `moon` (if it is not installed: `./bin/moon.mjs`, same arguments). No UI needed. The instance is `~/MoonView` (`moon path`); `moon help` lists every command, `moon docs cli` explains names, overrides and `--json`.

1. `moon docs craft` and `docs scene` first; then only the topics you need (`docs` lists them). `moon list` shows scenes to learn from.
2. State the idea in one sentence: which mathematics, what transforms into what, what the sound does.
3. `moon new <name>` prints the path; write the file, `moon check <name>`.
4. LOOK: `moon still <name> -t 2`, `moon sheet <name>`, `moon strip <name> -t 2`; read the PNGs. Iterate until you would post it. `--set k=0.5`, `--solo <layer>`, `--audio f.mp3` try things without editing.
5. Test the other format (`--format 16:9`). For sound: `moon listen <name> -t 2`.
6. `moon render <name> -f 9:16,16:9` → `out/<name>.mp4`, `out/<name>-16x9.mp4`.

With photographs, videos or scans: `moon docs media` first. `moon media add <file>`, `moon look <file>` finds eyes, depth, subject and moving points (`--figure`: the people of a video, frame by frame); open the picture it prints and correct the eyes by hand (`--eyes`) before aligning anything. Check the licence of what you download and keep credits.
What the film shows must also be explained by it: formulas and live values in the picture (`h.math`, `h.plot`), not only a title. Effects with a mathematics of their own: `flashlight` (a recognised figure becomes light, and a door to another picture), `phosphor` (CRT made of its lines), `mosh`, `onebit`/`dither`, `woodblock`/`bokashi` (`moon docs post`), blob tracking (`blobs`, `moon docs scene`).
Longer films: make each world its own scene, then `moon new <film> --shots a,b,c` and `moon cut <film> …` (`moon docs sequence`); join shots where their shapes and positions match, and look at each transition with `moon sheet <film> --from --to`.
If the user has the studio open (`moon ui`), saving the file updates their picture live; `moon show <name> -t 3` takes them to a moment.
Extending the engine: `docs/INTERNALS.md`.
