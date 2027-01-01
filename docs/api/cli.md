# cli
The `moon` command and the instance folder: names, defaults, overrides, driving the open studio. `moon help` lists every command.

**Program and instance are separate.** The program is this repository; `moon install` links it as one command, `moon`. Everything you make lives in the instance, `~/MoonView` (created by itself at the first command):
`scenes/` one file per film · `sounds/` music · `media/` pictures, videos, scans · `out/` films and stills, also in folders of your own (`out/chosen/iris.mp4` is still the film of `iris`) · `moon.json` defaults · `.moon/` state of the studio.
Another instance: `moon init <dir>`, then `--home <dir>` or `MOON_HOME=<dir>`. The commands work the same from any folder.

**Names.** `phasor` is `scenes/phasor.js` of the instance; something with a slash or `.js` is a path from where you are. `audio: { file: 'track.mp3' }` is looked up next to the scene, then in `sounds/`.
Results go to `out/<scene>.<ext>`, or `out/<scene>-16x9.<ext>` when the format is not the scene's own; `-o` writes elsewhere. A film replaces the previous one only when it is complete.

**Try without editing** (still, sheet, strip, check, render, info): `--set k=0.5` pins a param (`x,y,z` for vectors, repeatable) · `--solo <layer>` name or number from `moon info` · `--audio track.mp3` · `--duration 30`.
**Several at once**: `moon render phasor iris -f 9:16,16:9`.
**Defaults**: `moon config mbps 12`, `moon config mbps default`. Keys: port quality fps crf mbps cache. Flags win over them.

**To show and to judge**: `moon pack` puts every rendered film in `out/pack-films/` and in a zip: one page that opens anywhere, with sound, yes/maybe/no, notes, and a button that copies the verdict as text. `moon pack drafts=tata,fall done=marble,iris --title july` chooses films and divides them into chapters; `--size 0` keeps them as rendered. `--open`, or later `moon open pack-july`, shows it in the browser: a viewer that reads the page without its folder cannot play the films, and the page says so. Again on the same folder, only what changed is redone. `--one` makes a single file instead, `out/pack-july.html`, with the films inside the page (smaller: `--size 480`): nothing to unzip and nothing to lose, about 2 MB per film. The numbers in front of the names are the same in the page and in the verdict.
**To publish**: `moon pack --texts posts.json --size 0 --no-zip -o folder` makes the same page into a desk for posting: films by series or in their turn, a caption to copy in each language, a mark for what is already out. The file: `{series: {AXM: 'what holds it together'}, films: [{scene, as: 'AXM-01_hopf' (name of the files), code: 'AXM-01', title, series: 'AXM', post: 7 (its turn), at: .5 (where its cover is, 0..1), text: {en, it}}]}`. Numbers in a caption must be the film's own: read them in the scene.

**Films from several scenes**: `moon new trip --shots a,b,c`, then `moon cut trip …` (see `moon docs sequence`).

**Pictures**: `moon media`, `moon media add|rm`, `moon look <file>` (`--figure` cuts the people out, in a video frame by frame), `moon new x --picture photo.jpg` (see `moon docs media`).

**Cache**: `.moon/cache` keeps solved diffusions and the frames of videos, the least used go beyond `moon config cache` GB (2; 0 = off). `moon cache clear` is always safe.

**All the projects at a glance**: `moon posters` keeps one picture per scene (the most telling of five instants, redone when the file changes) and lays them on one sheet, `.moon/projects.jpg`: look at it instead of opening scenes one by one.

**Studio.** It opens on all the projects (`g` comes back to them). One per instance: `moon ui x` when it is already open just goes to `x`. `moon ui -d` runs it in the background, `moon stop` closes it, `moon status` tells. `moon show x -t 3 -f 16:9 --play` drives the window the user is looking at. Files dropped on it go to `media/`, are looked at, and appear in the scene as `await media('…')`.

**For programs**: `--json` prints one object per result (one line per film); errors are `{ok:false,error}` with exit code 1.
