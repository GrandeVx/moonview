# MoonView
Generative film engine: one WebGPU core (`src/core`), two hosts — headless Node (`src/node`, CLI `./bin/moon.mjs`) and the studio (`src/ui`).
- The model is the first user: anything the UI does must be possible from a scene file + CLI.
- User data (scenes, sounds, films) lives in the instance `~/MoonView`, reached by the `moon` command from anywhere. `scenes/` here is only the gallery copied into new instances: work on it with `./bin/moon.mjs --home . …`.
- To make visuals use the `moonview` skill. API: `./bin/moon.mjs docs [topic]`. To change the engine read `docs/INTERNALS.md`.
- No build step, TS with erasable syntax, `.ts` import extensions, core never imports Node or DOM-only APIs.
- Renders must be deterministic and seekable: no Math.random/Date in scenes or core, use `h/u/rng/hash`.
- Before finishing: `npm run check`, `npm test`, and look at rendered PNGs, not only at exit codes.
- When an option or function changes, update `docs/api/*.md`.
