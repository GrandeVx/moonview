![MoonView](assets/readme/banner.jpg)

# MoonView

Matematica in ingresso, luce in movimento in uscita. Un motore grafico per film generativi: scrivi una scena in JavaScript, la vedi dal vivo, la esporti come video per i social, con il suo suono. Tutto si può fare **da terminale**, quindi anche da un modello; lo studio è uno strato sopra lo stesso motore.

[Installazione](#installazione) · [Primo film](#il-primo-film) · [Foto e video](#foto-video-e-scansioni-3d) · [Studio](#lo-studio) · [Comandi](#i-comandi) · [Demo](#i-progetti-demo) · [Per un modello](#per-un-modello) · [Come funziona](#come-funziona)

![L'elenco dei progetti](assets/readme/projects.jpg)

## Installazione

Servono:
- **Node 24 o più recente** (`node --version`). Su Mac: `brew install node`.
- **Una GPU.** Sviluppato e provato su macOS con Apple Silicon; Windows e Linux non sono stati provati.
- **Per lo studio, un browser con WebGPU**: Chrome o Edge aggiornati.

ffmpeg non va installato: arriva con le dipendenze.

```sh
git clone https://github.com/GrandeVx/moonview
cd moonview
npm install
./bin/moon.mjs install
```

L'ultimo comando fa due cose, una volta sola: rende disponibile `moon` da qualsiasi cartella e crea `~/MoonView`, dove staranno i tuoi progetti, già con le demo dentro. Controlla che sia tutto a posto e parti:

```sh
moon doctor
moon
```

**Aggiornare**: `git pull && npm install` nella cartella del programma. I tuoi progetti non vengono toccati.
**Spostare il programma**: dopo averlo spostato, rilancia `./bin/moon.mjs install`.
**Disinstallare**: `moon uninstall` toglie il comando e lascia `~/MoonView`.

| se succede | allora |
|---|---|
| `command not found: moon` | apri un terminale nuovo; se non basta, `install` stampa la riga da aggiungere a `~/.zshrc` |
| `moon needs Node 24 or newer` | aggiorna Node |
| lo studio dice che manca WebGPU | apri lo stesso indirizzo in Chrome |
| un render rallenta o si ferma | macOS toglie la GPU ai lavori lunghi: riprende da solo; se insiste, `--quality 0.5` |

## Il primo film

```sh
moon new nodo            # crea ~/MoonView/scenes/nodo.js
moon edit nodo           # lo apre nel tuo editor
```

Sostituisci il contenuto con questo:

```js
// un nodo di luce che diventa una sfera; la camera sussulta a ogni colpo
import { scene, points, forms, morph, key, bloom } from 'moonview'

export default scene({
  duration: 8,
  params: {
    k: key([0, 0], [3, 1, 'inOutCubic'], [5, 1], [8, 0, 'inOutCubic']),
    colpo: f => f.hit('kick', .3),
  },
  camera: { yaw: f => f.t * .3, pitch: .25, dist: f => 3 - .15 * f.P.colpo },
  layers: [
    points(morph([forms.trefoil(), forms.sphere()], { k: 'P.k', mode: 'flow' }), { n: 3e6 }),
  ],
  post: [bloom()],
  audio: a => { for (let t = 0; t < 8; t++) a.kick(t) },
  hud: (h, f) => h.minimal({ title: 'nodo -> sfera', sub: `k = ${f.P.k.toFixed(2)}` }),
})
```

Poi guardalo e portalo fuori:

```sh
moon ui nodo                         # dal vivo: ogni salvataggio aggiorna l'immagine
moon still nodo --set k=0.5          # un fotogramma, provando un valore senza toccare il file
moon render nodo -f 9:16,1:1         # due video, verticale e quadrato
moon open nodo                       # lo riproduce
```

Da qui: `moon docs scene` spiega ogni campo, `moon docs forms` elenca le forme, `moon docs craft` come si arriva a qualcosa di bello.

**Con la tua musica**: metti il brano in `~/MoonView/sounds` e prova `moon render reactor --audio brano.mp3 --duration 30`. In una scena tua: `audio: { file: 'brano.mp3' }`, poi `f.feat('low')` e `f.hit('kick')` muovono quello che vuoi.

## Foto, video e scansioni 3D

![Persone e marmi, allineati sugli occhi](assets/readme/marble.jpg)

```sh
moon media add foto.jpg          # la copia in ~/MoonView/media
moon look foto.jpg               # trova occhi, profondità, soggetto; in un video anche i punti che si muovono
moon look clip.mp4 --figure      # ritaglia le persone, fotogramma per fotogramma
moon new ritratto --picture foto.jpg
```

`moon look` lavora tutto su questo computer; la prima volta scarica i modelli (circa 170 MB, liberi; altri 84 per `--figure`). Stampa un'immagine con quello che ha trovato: se gli occhi non sono precisi, `--eyes x,y,x,y` li mette a mano. Da lì in poi una scena può:

- **allineare** due volti sugli occhi e passare dall'uno all'altro: tendina ferma a metà, iride in iride, dissolvenze scritte in WGSL
- lavorare in **bianco e nero** come con un filtro davanti all'obiettivo, e dare a una foto **i toni di un'altra** (`like`)
- fare di una foto **punti di luce** che prendono rilievo, ruotano, diventano un altro volto o una statua in 3D
- **seguire** volti e punti in un video, con linee, etichette e finestre ingrandite
- accendere una **figura riconosciuta**: illumina quello che ha intorno e si apre su un'altra scena (`flashlight`)
- ridisegnare tutto come un **CRT**, con le linee che si alzano e si gonfiano dove c'è luce (`phosphor`), o con **datamoshing**, **1 bit** e **fukibokashi**, le sfumature delle stampe giapponesi
- trovare e numerare le **macchie** di un video (`blobs`), e scrivere **formule** con i valori dal vivo (`h.math`)
- ricolorare con le **palette**: `blueprint` `thermal` `spectral` `marble` e altre, o la tua

`moon docs media` spiega tutto. Le immagini delle demo sono libere: autori e licenze in [`media/CREDITS.md`](media/CREDITS.md). Le fotografie del David sono di Jörg Bittner Unna, CC BY 3.0.

## Lo studio

`moon` lo apre sull'elenco dei progetti: scrivi per cercare, clic o invio per aprire. Sotto ogni progetto ci sono duplica, rinomina e cestina; se hai già renderizzato un film, passandoci sopra parte.

![Un progetto aperto](assets/readme/studio.jpg)

Trascina una foto, un video o una scansione sulla finestra: finisce in `media/` e nella scena.

Dentro un progetto: il codice a sinistra, l'immagine a destra, sotto il tempo con suono, eventi e parametri.

| tasto | | tasto | |
|---|---|---|---|
| `spazio` | play / pausa | `g` | tutti i progetti |
| `←` `→` | un fotogramma, con `shift` un secondo | `d` | progetti e film accanto al codice |
| `i` `o` `x` | inizio, fine, togli intervallo | `f` `e` | solo immagine, solo editor |
| `1` … `4` | 9:16, 16:9, 1:1, 4:5 | `r` | render |
| `cmd invio` | salva ed esegui | `l` `m` `p` | loop, audio, parametri |
| `alt ↑` `↓` | cambia il numero sotto il cursore | `?` o `cmd k` | tutti i comandi |

### Montare un film da più scene

`new film`, nell'elenco dei progetti, chiede la scena d'apertura; le altre si aggiungono con `a`. I tagli stanno sopra la linea del tempo:

![Il montaggio di inside](assets/readme/montage.jpg)

- trascina un'inquadratura per spostarla, i suoi bordi per accorciarla, la diagonale per allungare la transizione
- `c` la divide al cursore, `canc` la toglie, `cmd z` torna indietro
- la riga sotto parla dell'inquadratura al cursore: durata, da che secondo della scena parte, come arriva

Ogni gesto riscrive il file del film, e da terminale si fa lo stesso:

```sh
moon new viaggio --shots iris,plankton,rain --trans light:.8 --dur 5
moon cut viaggio                             # le inquadrature, numerate
moon cut viaggio set 2 --from 12 --trans iris:1
moon cut viaggio move 3 1
```

`moon ui -d` lo lascia in sottofondo, `moon stop` lo chiude, `moon show iris -t 4` porta la finestra aperta su quel momento.

## I comandi

| | |
|---|---|
| `moon list` · `new` · `cp` · `mv` · `rm` · `edit` | gestire i progetti; `rm` sposta nel Cestino |
| `moon info` · `still` · `sheet` · `strip` · `check` · `listen` | guardare: dati, un fotogramma, tutto il film in un foglio, il movimento, gli errori, il suono |
| `moon media` · `look` | le foto e i video, e cosa si vede dentro |
| `moon posters` | un'immagine di ogni progetto, tutte in un foglio |
| `moon render phasor iris -f 9:16,16:9` | esportare, anche più film e formati insieme; `--ext mov` o `gif`, `--scale 2` per il 4K, `--fps 60`, `-q 4` per la qualità massima |
| `moon new film --shots a,b,c` · `cut` | montare un film da più scene |
| `moon films` · `open` | cosa è stato renderizzato, riprodurlo |
| `moon pack` | più film in una cartella e uno zip da guardare e giudicare, anche senza MoonView |
| `moon status` · `stop` · `doctor` | cosa gira, chiudere lo studio, controllare l'installazione |
| `moon config mbps 12` | preferenze: `port` `quality` `fps` `crf` `mbps` `cache` |
| `moon cache` | i calcoli lunghi già fatti: `denoise` è lento solo la prima volta |
| `moon docs [argomento]` · `help` | la documentazione, l'elenco completo |

I dati stanno in `~/MoonView`, separati dal programma: `scenes/` un file per film, `sounds/` la musica, `media/` foto video e scansioni, `out/` film e fotogrammi, `moon.json` le preferenze. Per averne un'altra: `moon init cartella`, poi `--home cartella` o `MOON_HOME`.

## I progetti demo

Sono in [`scenes/`](scenes) come codice, senza i video: `install` li copia in `~/MoonView`, dove puoi aprirli, modificarli e renderizzarli. Per riavere una demo originale: `moon new iris-2 --template iris`.

| scena | idea |
|---|---|
| `phasor` | rapporti di frequenza che diventano solidi, visti di lato, di fronte, piegati in anello e nodo |
| `solid` | la stessa idea, inchiostro su bianco: la traccia intera come colonna |
| `iris` | polvere → pennellata → occhio → buco nero (geodetiche di Schwarzschild) → stella |
| `rain` | pioggia, pavimento bagnato, una forma che muta a ogni colpo, una figura |
| `swarm` | 64 teste che tessono una sfera, con il codice agganciato all'immagine |
| `lace` | un pizzo che passa da curvatura 0 a −1 |
| `orbit-ascii` | una mano, una luna, anelli: 3D solido reso in ASCII, in loop |
| `one-light` | una lampada attraversa dieci equazioni |
| `denoise` | la vera ODE della diffusione: rumore → forma → rumore |
| `plankton` | tuffo in un universo microscopico che contiene una galassia |
| `inside` | un film di 43 secondi montato con le altre: un occhio si apre, si cade nella pupilla, in fondo c'è di nuovo l'occhio |
| `marble` | l'occhio del David diventa un occhio vero; sei persone accanto al marmo che gli somiglia; la luce passa da uno all'altro e si fa statua |
| `herd` | un video letto tre volte: punti seguiti, ingranditi, sollevati in rilievo; ogni punto trovato è una nota |
| `reactor` | audio-reattivo: `moon render reactor --audio brano.mp3` |

## Per un modello

La skill è in [`.claude/skills/moonview`](.claude/skills/moonview/SKILL.md). Il ciclo di lavoro:

```sh
moon docs craft && moon docs scene    # l'API, per argomenti
moon new nome                         # stampa il percorso del file da scrivere
moon check nome                       # errori sulla riga giusta, esposizione
moon sheet nome                       # il film in un foglio da guardare
moon strip nome -t 2                  # fotogrammi consecutivi: il movimento
moon listen nome -t 2                 # il suono in testo: livelli, tempo, eventi, figura
moon render nome
```
Ogni comando accetta `--json`. Con lo studio aperto, ogni file salvato aggiorna l'immagine dal vivo.

## Come funziona

| | |
|---|---|
| **Forma** | una funzione `campione → punto`, scritta in WGSL. Le forme si compongono: `morph`, `warp`, `repeat`, `trail`, `diffusion` restituiscono forme |
| **Luce** | ogni campione deposita energia in un buffer HDR. Milioni per fotogramma, con motion blur e profondità di campo esatti |
| **Parametri** | un segnale `f => valore` in `params` diventa `P.nome` in ogni shader e `f.P.nome` in JS |
| **Suono** | `z = L + iR`: lo stesso numero complesso si ascolta e si disegna. Si sintetizza una partitura o si analizza un file |
| **Tempo** | ogni istante è riproducibile al bit e raggiungibile direttamente |

## Struttura

`src/core` motore (nessuna dipendenza da Node o browser) · `src/node` comando, export, server · `src/ui` studio · `scenes` demo · [`docs/api`](docs/api) riferimento · [`docs/INTERNALS.md`](docs/INTERNALS.md) per estendere il motore · `docs/banner.js` l'immagine in cima, fatta con MoonView · `test`

`npm run check` · `npm test`

Il carattere è Inconsolata, con licenza [SIL Open Font](assets/fonts/LICENSE). `moon look` usa YuNet (MIT), Depth Anything V2 Small (Apache 2.0) e BiRefNet lite (MIT).
