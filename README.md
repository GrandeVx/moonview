![MoonView](assets/readme/banner.jpg)

# MoonView

**An environment where mathematics becomes something you can see.**

Mathematics sits underneath everything: the curl of a wave, the light on a pearl, the way a crowd moves, a chord. Usually it stays on the page. MoonView starts from a simple thought: if mathematics describes the world, it can also be used to take the world apart, change it, and turn it into art.

You bring an idea. An AI model finds the mathematics in it, writes it as a scene, looks at the result, and keeps working until it is a film with its own sound. MoonView is the engine, the command line and the studio that make this possible: a place to experiment.

![Four films: Hokusai's wave drawn by circles, the field between two fingers, Klimt's Kiss as a tree of tiles, the Hopf fibration](assets/readme/studies.webp)

[The idea](#the-idea) · [Made for agents](#made-for-agents) · [Install](#install) · [First film](#your-first-film) · [What it can do](#what-it-can-do) · [Studio](#the-studio) · [Commands](#commands) · [Demos](#demo-projects) · [How it works](#how-it-works)

## The idea

Take Hokusai's wave. Any outline, however intricate, is a sum of circles turning at different speeds: this is Fourier's discovery. Four circles give a clumsy bump. With a hundred and seventy-four, the claws of foam are there. Then the camera moves, and the same curve is unrolled in time.

![The wave; four circles; 174 circles; the same curve unrolled in time](assets/readme/wave.jpg)

The formula on screen is not a caption: it is the one drawing the picture, and its numbers are the values of that very frame. This is the rule behind what is made here: **the mathematics is real, and you can watch it work.**

Every film starts from a question:

| The thought | The mathematics in it | What you see |
|---|---|---|
| Is a wave made of circles? | Fourier series: $`z(t)=\sum_k c_k\,e^{2\pi i f_k t}`$ | wheels turning on wheels draw Hokusai's wave |
| What is in the gap between two fingers? | the field between two opposite charges: $`E_0 \propto 1/d`$ | Michelangelo's hands come closer until the air sparks |
| How few squares does a kiss need? | a tree that splits only where colour varies: $`\sigma^2(Q)`$ | Klimt's gold becomes a city of tiles |
| Could you walk into a painting? | perspective, undone: $`x'=f\,X/Z`$ | Raphael's *School of Athens* opens into a corridor |
| Does the starry night really flow? | structure tensor and energy spectrum: $`E(k)\propto k^{-5/3}`$ | brush strokes become a current, then are weighed against a real fluid |

These are studies made with MoonView on paintings in the public domain. The scenes included in this repository are in [Demo projects](#demo-projects).

## Made for agents

MoonView is designed for a model to use and a person to direct. A model does not need sliders: it can write mathematics, run a command and look at a picture. So everything here is a text file and a command, and anything the studio does can be done from the terminal.

```mermaid
flowchart LR
  A(["your thought"]) --> B["find the<br/>mathematics"] --> C["write<br/>the scene"] --> D["render<br/>a few frames"] --> E{"look and<br/>listen"}
  E -- "not yet" --> C
  E -- "yes" --> F(["film"])
```

What makes the loop work:

- **It can see.** `moon still`, `moon sheet` and `moon strip` turn a film into pictures the model can open: one instant, the whole story, the motion.
- **It can hear.** `moon listen` describes the sound in text: levels, tempo, events, even the figure it draws.
- **It can correct itself.** `moon check` points to the line of an error and measures exposure. `--set k=0.5` tries a value without touching the file.
- **It can learn the tool on its own.** `moon docs` is the whole reference, in short topics. Every command accepts `--json`.
- **It can repeat itself.** The same file gives the same film, and any instant can be reached directly.

### How to ask

With [Claude Code](https://claude.com/claude-code), open `~/MoonView`: a note in there tells it where to start. In a clone of this repository it also finds the [`moonview` skill](.claude/skills/moonview/SKILL.md). With any other agent that can run commands, tell it to start from `moon docs craft` and `moon docs scene`. Then say what you have in mind:

> *I keep thinking that a crowd is a fluid. Show me where it starts to flow.*

> *Take this photo, find the eye, and turn the iris into an orbit.*

> *Two notes that almost agree. I want to see the disagreement.*

Keep the studio open while it works: every time the model saves the file, your picture changes.

## Install

You need:

- **Node 24 or newer** (`node --version`). On a Mac: `brew install node`.
- **A GPU.** Developed and tested on macOS with Apple Silicon; Windows and Linux have not been tested.
- **For the studio, a browser with WebGPU**: a recent Chrome or Edge.

```sh
npm install -g @grandevx/moonview
moon doctor    # is everything in place?
moon           # open the studio
```

The first command you run creates `~/MoonView`, where your projects will live, with the demos already inside. The photographs two of the demos use are downloaded the first time they are needed (16 MB). To have a look without installing: `npx @grandevx/moonview`.

This is version 0.1, and experimental: names and options may still change.

<details>
<summary>From the source, to change the engine</summary>

```sh
git clone https://github.com/GrandeVx/moonview
cd moonview
npm install
./bin/moon.mjs install    # makes this copy answer to `moon`, from any folder
```

To update it: `git pull && npm install`. If you move the folder, run `install` again.

</details>

<details>
<summary>Updating, uninstalling, and when something goes wrong</summary>

- **Update**: `npm install -g @grandevx/moonview@latest`. Your projects are not touched.
- **Uninstall**: `npm uninstall -g @grandevx/moonview`, or `moon uninstall` if it came from the source. `~/MoonView` stays.

| If you see | Then |
|---|---|
| `command not found: moon` | open a new terminal; from the source, `install` prints the line to add to `~/.zshrc` |
| another program answers to `moon` | use `moonview`: it is the same command |
| `ffmpeg is missing` | npm did not run the script that downloads it: `brew install ffmpeg`, or install again with `--allow-scripts=ffmpeg-static` |
| `moon needs Node 24 or newer` | update Node |
| the studio says WebGPU is missing | open the same address in Chrome |
| a render slows down or stops | macOS takes the GPU away from long jobs; it resumes on its own. If it keeps happening, use `--quality 0.5` |

</details>

## Your first film

A thought: *two whole numbers can tie a knot. What happens between one number and the next?*

Wind a line twice around a ring while it turns *q* times around the tube. When *q* is odd the ends meet and the knot is tied. In between, it comes undone.

![q = 3, a trefoil; q = 4.49, undone; q = 5; q = 7](assets/readme/knot.jpg)

`moon new knot` creates `~/MoonView/scenes/knot.js`. Put this in it:

```js
// two whole numbers tie a knot; between one number and the next, it comes undone
import { scene, points, form, key, bloom, TAU } from 'moonview'

// the mathematics: a point of light for every v from 0 to 1, millions of them in each frame
const knot = form(`
  let a = 2.*TAU*v;                       // twice around the ring
  let b = P.q*a/2. + 1.1*h.x;             // q times around the tube, every thread a little later
  let r = .62 + .27*cos(b);
  pos = vec3f(r*cos(a), r*sin(a), .27*sin(b));
`, { strands: 180 })

export default scene({
  duration: 9,
  // q in time: it rests on 3, 5 and 7, and crosses everything in between
  params: { q: key([1, 3], [2.5, 5, 'inOutCubic'], [4, 5], [5.5, 7, 'inOutCubic'], [7, 7], [8.5, 3, 'inOutCubic']) },
  camera: { yaw: f => .5 * Math.sin(f.t * TAU / 9), pitch: .35, dist: f => 3.1 - .2 * f.hit('kick', .4) },
  layers: [points(knot, { n: 6e6, gain: .35 })],
  post: [bloom()],
  // the same numbers, heard: two tones in the ratio 2 : q
  audio: a => {
    for (const [t, q] of [[0, 3], [2.5, 5], [5.5, 7]]) {
      a.kick(t, .8)
      a.chord({ at: t, dur: 2.6, base: 55, ratios: [2, q], amps: [.3, .2], signs: [1, -1] })
    }
  },
  // the same numbers, read: the formula, with the value of this frame
  hud: (h, f) => {
    h.math(String.raw`r = R + \rho\cos\frac{q\,\theta}{2}`, 90, h.H * .77, { size: 52 })
    h.math(String.raw`q = \live{${f.P.q.toFixed(2)}}`, 90, h.H * .84, { size: 52 })
  },
})
```

Look at it, question it, take it out:

```sh
moon ui knot                       # live: every save updates the picture
moon still knot --set q=4          # what does an even number do? (it ties nothing)
moon render knot -f 9:16,16:9      # two videos, vertical and wide
moon open knot                     # play it
```

From here: `moon docs scene` explains every field, `moon docs forms` lists the ready-made shapes, `moon docs craft` is about getting from correct to beautiful.

## What it can do

| | |
|---|---|
| **Shapes** | knots, attractors, orbitals, fractals, trees, lace, or any formula of your own; each one can turn into any other |
| **Worlds** | fluids, particles, slime mould, black holes, the real equation of a diffusion model |
| **Light** | millions of points per frame, motion blur, depth of field, bloom, wet floors |
| **Sound** | written from the same numbers as the picture, or taken from your music: `moon render reactor --audio track.mp3` |
| **Writing** | formulas with live values, plots, the scene's own code, instruments and labels tied to what they measure |
| **Styles** | CRT, one-bit dithering, datamoshing, Japanese woodblock gradients (*fukibokashi*), ASCII, palettes |
| **Output** | 9:16, 16:9, 1:1, 4:5 or any size; mp4, mov, gif; 4K, 60 frames per second |

### The world as material

The starting point can also be a photograph, a video or a 3D scan. MoonView looks at it and finds what can be measured: faces and eyes, depth, the subject, moving points, whole figures. It all happens on your computer.

![A man is recognised and measured, turns to light, and opens onto Friedrich's Wanderer drawn by CRT lines](assets/readme/figure.jpg)

Here a man is recognised in a video and the deepest point of his figure is found. He becomes a lamp that lights the hill, then a door: inside is Friedrich's *Wanderer* (1818), drawn by the lines of a cathode-ray tube.

```sh
moon media add photo.jpg               # copies it into ~/MoonView/media
moon look photo.jpg                    # eyes, depth, subject; in a video, also the points that move
moon look clip.mp4 --figure            # cuts the people out, frame by frame
moon new portrait --picture photo.jpg
```

`moon look` prints a picture of what it found. Look at it: if the eyes are off, set them by hand with `--eyes x,y,x,y`. The first time it downloads its models (about 170 MB, plus 84 for `--figure`). A scene can then:

- **align** two faces on their eyes and pass from one to the other, iris into iris
- turn a photograph into **points of light** that take on depth, rotate, and become another face or a statue
- **follow** faces, points and blobs, with lines, labels and magnified insets
- **light up a figure**, so that it illuminates what is around it or opens onto another scene
- work in **black and white** as if with a filter on the lens, or borrow the tones of another picture

![People and marble, aligned on the eyes](assets/readme/marble.jpg)

`moon docs media` has the details.

## The studio

The studio is a window on the same files, for when you want to put your hands on them. `moon` opens it on all your projects: type to search, click to open, hover to play what has been rendered.

![The list of projects](assets/readme/projects.jpg)

Inside a project there is the code on the left, the picture on the right and time below, with the sound, its events and every parameter as a curve. Drop a photo, a video or a scan on the window and it lands in the scene.

![An open project](assets/readme/studio.jpg)

<details>
<summary>Keys</summary>

| Key | | Key | |
|---|---|---|---|
| `space` | play / pause | `g` | all projects |
| `←` `→` | one frame, with `shift` one second | `d` | projects and films beside the code |
| `i` `o` `x` | in, out, clear the range | `f` `e` | picture only, editor only |
| `1` … `4` | 9:16, 16:9, 1:1, 4:5 | `r` | render |
| `cmd enter` | save and run | `l` `m` `p` | loop, sound, parameters |
| `alt ↑` `↓` | change the number under the cursor | `?` or `cmd k` | every command |

</details>

### Longer films

A film can be cut from several scenes. In the studio the shots sit above the timeline: drag one to move it, its edges to trim it, the diagonal to lengthen a transition; `c` splits, `delete` removes, `cmd z` undoes.

![Cutting the film "inside"](assets/readme/montage.jpg)

Every gesture rewrites the film's own file, and the terminal does the same:

```sh
moon new journey --shots iris,plankton,rain --trans light:.8 --dur 5
moon cut journey                             # its shots, numbered
moon cut journey set 2 --from 12 --trans iris:1
moon cut journey move 3 1
```

## Commands

| | |
|---|---|
| `moon list` · `new` · `cp` · `mv` · `rm` · `edit` | manage projects; `rm` moves to the Trash |
| `moon still` · `sheet` · `strip` | look: one frame, the whole film on a sheet, the motion |
| `moon check` · `listen` · `info` | errors and exposure, the sound in text, the facts |
| `moon media` · `look` | photos, videos and scans, and what is in them |
| `moon render phasor iris -f 9:16,16:9` | export, several films and formats at once; `--ext mov` or `gif`, `--scale 2` for 4K, `--fps 60`, `-q 4` for the finest quality |
| `moon new film --shots a,b,c` · `cut` | cut a film from several scenes |
| `moon films` · `open` · `posters` | what has been rendered, play it, a picture of every project |
| `moon pack` | films in a folder and a zip, to watch and judge anywhere, without MoonView |
| `moon ui` · `show` · `status` · `stop` | open the studio, drive it from the terminal, see what is running, close it |
| `moon config` · `cache` · `doctor` | preferences, saved computations, a check of the installation |
| `moon docs [topic]` · `help` | the reference, the full list |

Your work lives in `~/MoonView`, apart from the program: `scenes/` one file per film, `sounds/`, `media/`, `out/` for films and frames, `moon.json` for preferences. To have another one: `moon init folder`, then `--home folder` or `MOON_HOME`.

## Demo projects

They are in [`scenes/`](scenes) as code, without the videos, and are copied into `~/MoonView` to open, change and render. To get a clean copy back: `moon new iris-2 --template iris`.

| Scene | Idea |
|---|---|
| `phasor` | frequency ratios become solids, seen from the side, head-on, bent into a ring and a knot |
| `solid` | the same idea in ink on white: a whole piece of music standing up as a column |
| `iris` | dust → brush stroke → eye → black hole (Schwarzschild geodesics) → star |
| `rain` | night rain, a wet floor, a shape that changes at every hit, a figure |
| `swarm` | sixty-four heads weave a sphere nobody drew, with the code tied to the picture |
| `lace` | a doily whose space goes from curvature 0 to −1, and ruffles |
| `orbit-ascii` | a hand, a moon, rings: solid 3D drawn in ASCII, in a loop |
| `one-light` | one lamp crosses ten equations |
| `denoise` | the real probability-flow equation of a diffusion model: noise → form → noise |
| `plankton` | a dive into a microscopic universe that holds a galaxy |
| `marble` | the eye of the David becomes a living eye; six people beside the marble that resembles them; the light passes between them and becomes a statue |
| `herd` | one video read three ways: points followed, magnified, raised into relief; every point found is a note |
| `inside` | 43 seconds cut from the others: an eye opens, we fall through the pupil, and at the bottom there is the eye again |
| `reactor` | give it your music: `moon render reactor --audio track.mp3` |

## How it works

| | |
|---|---|
| **Form** | a function from a sample to a point in space, written in WGSL. Forms compose: `morph`, `warp`, `repeat`, `trail` and `diffusion` return forms |
| **Light** | every sample leaves a little energy in a high-range image: a line is bright because many samples landed there |
| **Parameters** | a signal `f => value` in `params` is `P.name` in every shader and `f.P.name` in JavaScript: one number for shape, sound and text |
| **Sound** | $`z = L + iR`$: left and right make one complex number, so the same signal can be heard and drawn |
| **Time** | every instant can be reproduced and reached directly |

One WebGPU engine runs in two places: in Node for the terminal, in the browser for the studio. There is no build step.

```
src/core    the engine; depends on neither Node nor the browser
src/node    the moon command, video export, the studio's server
src/ui      the studio
scenes      the demos
docs/api    the reference, the same as moon docs
test        npm test · npm run check
scripts     the npm package: npm run package
```

To extend the engine, start from [`docs/INTERNALS.md`](docs/INTERNALS.md). The picture at the top of this page is a scene too: [`docs/banner.js`](docs/banner.js).

## Licence and credits

The code is under the [MIT licence](LICENSE). Pictures and type keep their own:

- **Pictures in the demos**: free to use, authors and licences in [`media/CREDITS.md`](media/CREDITS.md). The photographs of the David are by Jörg Bittner Unna, CC BY 3.0.
- **Pictures on this page**: the works of Hokusai, Michelangelo, Klimt and Friedrich are in the public domain; the man on the hill is from a [video on Pexels](https://www.pexels.com/video/17968521/).
- **Models used by `moon look`**: YuNet (MIT), Depth Anything V2 Small (Apache 2.0), BiRefNet lite (MIT), ORMBG (Apache 2.0).
- **Type**: Inconsolata ([SIL Open Font License](assets/fonts/LICENSE)) and the formula fonts of KaTeX ([MIT](assets/fonts/LICENSE-math)).
