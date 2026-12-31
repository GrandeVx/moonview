<img src="assets/icon.svg" width="56" height="56" alt="">

# MoonView

Matematica in ingresso, luce in movimento in uscita. Un motore grafico per film generativi, pensato perché **un modello lo usi al 100% da terminale**; la UI è un secondo ospite dello stesso motore.

```sh
npm install
./bin/moon.mjs install        # una volta sola: crea il comando `moon` e la cartella ~/MoonView
```
Da qui in poi `moon` funziona da qualsiasi cartella. Serve Node ≥ 24 e una GPU.

```sh
moon                          # apre lo studio
moon list                     # le scene
moon new nome                 # una scena nuova (--template sound, iris, …)
moon render phasor            # ~/MoonView/out/phasor.mp4, 1080×1920, con audio
moon render phasor iris -f 9:16,16:9   # più film, più formati
moon open phasor              # lo riproduce
moon help                     # tutto il resto
```

## L'istanza

Il programma sta in questo repository, i dati in `~/MoonView`:

| | |
|---|---|
| `scenes/` | un file per film; nasce con una copia della galleria |
| `sounds/` | la musica: `audio: { file: 'brano.mp3' }` oppure `--audio brano.mp3` |
| `out/` | film e fotogrammi |
| `moon.json` | le preferenze: `moon config mbps 12` |

Un'altra istanza: `moon init cartella`, poi `--home cartella` o `MOON_HOME`. Lo studio è uno per istanza: `moon ui -d` lo lascia in sottofondo, `moon status` dice cosa gira, `moon stop` lo chiude, `moon show iris -t 4` porta la finestra aperta su quel momento. `moon uninstall` toglie il comando e lascia i dati.

## Lo studio

Si apre sull'elenco dei progetti: un'immagine per ciascuno, e passandoci sopra parte il film già renderizzato. Scrivi per cercare, frecce e invio (o un clic) per aprire; sotto ogni progetto duplica, rinomina, cestina. Dentro un progetto, `projects` in alto o il tasto `g` riportano all'elenco, `files` o `d` apre la colonna con progetti e film accanto al codice, `?` mostra tutti i comandi.

## Come funziona

| | |
|---|---|
| **Forma** | una funzione `campione → punto`, scritta in WGSL. Le forme si compongono: `morph`, `warp`, `repeat`, `trail`, `diffusion` restituiscono forme |
| **Luce** | ogni campione deposita energia in un buffer HDR. Milioni per fotogramma, con motion blur e profondità di campo esatti |
| **Parametri** | un segnale `f => valore` in `params` diventa `P.nome` in ogni shader e `f.P.nome` in JS |
| **Suono** | `z = L + iR`: lo stesso numero complesso si ascolta e si disegna. Si sintetizza una partitura o si analizza un file |
| **Tempo** | ogni istante è riproducibile al bit e raggiungibile direttamente |

## Per il modello

La skill è in `.claude/skills/moonview`. Il ciclo di lavoro:

```sh
moon docs [argomento]         # l'API
moon new nome                 # da template
moon check nome               # errori WGSL sulla riga giusta, esposizione
moon still nome -t 2.5        # un fotogramma
moon sheet nome               # il film in un foglio
moon strip nome -t 2          # fotogrammi consecutivi: il movimento
moon listen nome -t 2         # il suono in testo: livelli, tempo, eventi, figura XY
moon info nome -t 2           # durata, livelli, valori dei parametri
moon still nome --set k=0.5 --solo 2   # prova senza toccare il file
moon render nome [-q 4] [--scale 2] [--fps 60] [--ext mov]
```
Ogni comando accetta `--json`. Con lo studio aperto, ogni file salvato dal modello aggiorna l'immagine dal vivo.

## La galleria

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
| `reactor` | audio-reattivo: `moon render reactor --audio brano.mp3` |

## Struttura

`src/core` motore (nessuna dipendenza da Node o browser) · `src/node` CLI, export, server · `src/ui` studio · `scenes` film · `docs/api` riferimento · `docs/INTERNALS.md` per estendere il motore · `test`

`npm run check` · `npm test`
