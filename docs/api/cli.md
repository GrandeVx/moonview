# cli
The `moon` command and the instance folder: names, defaults, overrides, driving the open studio. `moon help` lists every command.

**Program and instance are separate.** The program is this repository; `moon install` links it as one command, `moon`. Everything you make lives in the instance, `~/MoonView` (created by itself at the first command):
`scenes/` one file per film · `sounds/` music · `media/` pictures, videos, scans · `out/` films and stills · `moon.json` defaults · `.moon/` state of the studio.
Another instance: `moon init <dir>`, then `--home <dir>` or `MOON_HOME=<dir>`. The commands work the same from any folder.

**Names.** `phasor` is `scenes/phasor.js` of the instance; something with a slash or `.js` is a path from where you are. `audio: { file: 'track.mp3' }` is looked up next to the scene, then in `sounds/`.
Results go to `out/<scene>.<ext>`, or `out/<scene>-16x9.<ext>` when the format is not the scene's own; `-o` writes elsewhere. A film replaces the previous one only when it is complete.

**Try without editing** (still, sheet, strip, check, render, info): `--set k=0.5` pins a param (`x,y,z` for vectors, repeatable) · `--solo <layer>` name or number from `moon info` · `--audio track.mp3` · `--duration 30`.
**Several at once**: `moon render phasor iris -f 9:16,16:9`.
**Defaults**: `moon config mbps 12`, `moon config mbps default`. Keys: port quality fps crf mbps cache. Flags win over them.

**Films from several scenes**: `moon new trip --shots a,b,c`, then `moon cut trip …` (see `moon docs sequence`).

**Pictures**: `moon media`, `moon media add|rm`, `moon look <file>`, `moon new x --picture photo.jpg` (see `moon docs media`).

**Cache**: `.moon/cache` keeps solved diffusions and the frames of videos, the least used go beyond `moon config cache` GB (2; 0 = off). `moon cache clear` is always safe.

**All the projects at a glance**: `moon posters` keeps one picture per scene (the most telling of five instants, redone when the file changes) and lays them on one sheet, `.moon/projects.jpg`: look at it instead of opening scenes one by one.

**Studio.** It opens on all the projects (`g` comes back to them). One per instance: `moon ui x` when it is already open just goes to `x`. `moon ui -d` runs it in the background, `moon stop` closes it, `moon status` tells. `moon show x -t 3 -f 16:9 --play` drives the window the user is looking at. Files dropped on it go to `media/`, are looked at, and appear in the scene as `await media('…')`.

**For programs**: `--json` prints one object per result (one line per film); errors are `{ok:false,error}` with exit code 1.
