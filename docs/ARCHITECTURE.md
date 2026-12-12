# Architecture

SFX Workbench is a static single-page app. The browser loads `index.html`, `css/style.css` and the ES module graph
rooted at `src/main.js`. There is no framework and no runtime dependency. The same sources are bundled by esbuild into
one offline HTML file (`npm run build`).

## Layers

```
src/config   data: effect specs, presets, tool and generator specs
   │
src/app      UI: state, rendering, events, playback, files        ──uses──▶  src/dsp, src/io
   │
src/main.js  boot and global wiring; makes a tab for every module

src/modules  larger tools in their own tab   ──uses──▶  src/app/host.js only (and src/dsp, src/io, src/config)

src/vendor   copied-in builds (Playhead), used by src/app only
```

`src/dsp` and `src/io` are pure: they import nothing from the UI, never touch the DOM or Web Audio, and run in Node.
This boundary is enforced by ESLint (`no-restricted-imports`) and is what makes the DSP testable.

## Data model

- **Channels**: `Float32Array[]`, one array per channel, equal lengths. All DSP takes and returns Channels.
- **Sound** (library item): `{ id, name, sr, ch, bits, isFloat, origin, ver, undo }`. `bits` and `isFloat` describe the
  source file and are the default save format. `ver` increments on every edit and is part of every cache key.
- **Effect**: `{ id, type, on, p }`. `type` keys both `FX` (processor) and `FXDEF` (UI definition).
- **Parameter spec**: `{ k, l, min, max, step, log, u, d, type, opts, when, whenNot }`. One format for effects, tools
  and the generator; `paramRow()` in `src/app/controls.js` turns a spec into a labelled control.

Shapes are documented as JSDoc typedefs in `src/dsp/types.js`.

## Signal flow

```
Source sound ──▶ effect chain (processChain) ──▶ finish() ──▶ output lane (heard, drawn, cached)
     │                                                 └──▶ encodeFor(): optional resample, peak ceiling, WAV encode ──▶ save
     └──▶ encodeFor() ──▶ Save source WAV (the edited source, no effects or finishing)
```

- The output is computed lazily by `ensureOut()` (`src/app/output.js`) and cached by
  `soundId:ver:chainJSON:finishingJSON` (plus `:ph` when Playhead's onsets are used). Call `scheduleRender()` after
  anything that can change it.
- Finishing (`src/app/finish.js`) is part of what the user hears, so playback and saved files match. Variations, slices
  and loops run through the same finishing. Loops skip trimming and de-click fades, which would break the seam.
- The Slice & loop tools work on the source sound without the effect chain; the UI says so.

## UI state and rendering

All state lives in `S` (`src/app/state.js`). Modules mutate it and call the specific render function:

| Function | Module | Redraws |
|---|---|---|
| `renderLibrary` | library.js | the library list |
| `renderDeck` | deck.js | sound name, info chips, export menus, source waveform |
| `renderChain` | panels/effects.js | effect cards |
| `renderVarParams`, `renderVars` | panels/variations.js | variation settings and list |
| `renderMix` | panels/combine.js | mode chips, sources, parameters; the layer stack's timeline via `renderTimeline` (panels/layers.js) |
| `drawLayers` | panels/layers.js | the layer timeline (ruler, folder, lanes); cheap enough for every drag move |
| `renderGenParams` | panels/generate.js | generator parameters |
| `updateSliceInfo` | panels/slice.js | take list and markers |
| `drawSrc`, `drawOut`, `drawGen` | draw.js | canvases |

Modules import each other's render functions; the cycles are safe because nothing is called while modules are being
evaluated, only after `boot()`.

## Inputs: recorder and folders

- Import: WAV and AIFF are parsed by `src/io/wav.js` (exact samples, bit depth, metadata). Everything else goes to the
  browser's decoder in `decodeFile()` (`src/app/files.js`) at the sample rate `probeMedia()` (`src/io/probe.js`) reads
  from the file's header, using an OfflineAudioContext at that rate. The probe also says whether a file is a video,
  how many sound tracks it has and whether its codec can be decoded at all, so failures get a reason. Videos open the
  video import dialog (`src/app/videoimport.js`), which plays the file in a `<video>` element above the decoded sound's
  waveform and imports takes, a selection or the whole sound.

- `src/app/recorder.js` opens the microphone with browser voice processing off (unless the user turns "Raw input"
  off), creates a dedicated AudioContext at the track's sample rate and captures float samples with an AudioWorklet
  (code loaded from a Blob URL so it works in the single-file build). States: off, idle (meter only), armed (waiting for
  the threshold, keeping a 150 ms pre-roll), recording. Finished takes become library sounds named `rec_NN`.
- `src/app/folders.js` lists folders through a small node interface (`{ name, list() }`) with two implementations: File
  System Access handles (persisted in IndexedDB by `src/app/store.js`) and a tree built from an
  `<input webkitdirectory>` upload. Previews are decoded by `decodeFile()` in `src/app/files.js` and cached (24 files).
- `src/app/kurator.js` is the link to Kurator, a local asset manager. Kurator opens the page with
  `#kurator=<http://127.0.0.1:port>&link=<token>`; `parseLink()` in `src/app/kuratorlink.js` (pure, tested) accepts
  loopback addresses only, and the hash is removed from the address (kept in sessionStorage for reloads). The sounds
  load from `GET /api/sfx/link/<token>/file/<n>` (fetch with `targetAddressSpace: 'loopback'`: Chrome's Local Network
  Access prompt) and carry `kur` (their index in the link). While the link is on, `setSaveTarget()` in `files.js`
  sends every save to `POST .../save?name=&src=` instead of downloading (sets as single files, not a zip); `src` is the
  `kur` of the sound saved from, else of the selected sound.
- `src/app/inbox.js` takes sounds from other pages of the same origin (the Ballistic Foley Lab). The sender opens a
  window named `sfxworkbench` and posts `{ type: 'sfxworkbench:import', v: 1, id, from, group, files: [{ name, bytes, role }] }`;
  `parseImport()` in `src/app/sendlink.js` (pure, tested) checks it and cleans the file names, and the files go through
  `importFiles()` like dropped files. Each sound gets `group` (shown as a collapsible row by `renderLibrary()`, laid
  out by the pure `libraryRows()` in `src/app/libgroups.js`; `S.libOpen` keeps which groups are closed). Files with
  role `stem` are linked to the mix they came with (`mix.stems`, `stem.stemOf`): the mix gets a Layers button
  (`loadStems()`), and the stems replace the layer stack at once only when `stackIsFree()` finds nothing the user built
  there. The page posts `sfxworkbench:ready` to its opener at boot (a sender whose first message came before the page
  loaded sends again) and `sfxworkbench:imported` with the id once the files are in. Messages from any other origin
  are ignored, and an id already imported is answered without a second copy.

## Generator engines

`ENGINES` in `src/config/generator.js` lists the Generate tab engines. Each names its DSP render function, its parameter
groups and its dice types. `src/app/panels/generate.js` is generic: it builds the engine switch, dice buttons and
parameter panels from that table and keeps separate parameters per engine in `S.gParams`.

## Accents

`src/dsp/accents.js` analyses the structure of a sound (`analyzeStructure`) and mixes accents into it
(`renderAccents`). Anchors are resolved to sample positions from the analysis, each accent kind renders a mono grain
from the slot params and a context (source, anchor, analysis), and grains are mixed at a level relative to the local
loudness. Lead-in accents that start before 0 shift the whole sound by `lead` samples. The panel
(`src/app/panels/accents.js`) builds on the sound with its effect chain but without finishing, so finishing still
applies when the result is saved. Variations call `renderAccents` with `jitter: true` and a per-file seed.

## Generator engines with an input sound

Two engines read the selected library sound, kept outside the engine params so rolling types keeps it: Resynth
(`measure: true`, the measurement in `S.gMeasured`) and Reaction (`drive: true`, the action in `S.gDrive` with the
chosen "Follow" curve). The panel turns the action into a drive curve (`levelCurve`, or a Playhead curve through
`normalizeCurve`) and passes it to `reactionGen` as `driveCurve`, `driveRate` and `actionCh`.

## Playhead (optional analysis)

`src/app/playhead.js` wraps the vendored Playhead core. `PH.on` is the user's switch (localStorage, default off). Every
use goes through `phDoc(key, sound, slot, onReady)`: it returns the cached Playhead document or null, starts the
analysis if needed and calls `onReady` once when it arrives. Analyses run one at a time; a newer request in the same
slot ('src', 'out', 'acc', 'ref', 'gen', 'drv', 'mix') replaces an older one that has not started, so dragging a
slider does not queue stale work. Keys follow the audio (sound id and version, output cache key, generator version).

The look of the Playhead view is `PH.look` (a look name or code, remembered): `drawPhStrip` passes it to Playhead's
`drawStrip`, and `src/app/lookbar.js` offers the looks (`lookFits` disables those a sound cannot use), shows the
legend and links to the feedback form. Playhead's own tools run through `phProcess` (`src/app/panels/phtools.js`) on
the source sound and add their outputs to the library.

The DSP never imports Playhead (ESLint checks). The panels turn Playhead results into plain data first: events become
`[{ at, strength }]` for `renderAccents`, curves become 0..1 arrays for `reactionGen` and the morphs (`morphAmount`),
and onsets become sample positions (`phOnsets`) that `ensureOut` hands the chain as `ctx.onsets` for a stretch that keeps
every attack (the output key notes it, so the output renders again when the analysis arrives). With `PH.on` false none
of this runs and the panels pass nothing extra, which is what makes the with/without comparison exact.

The layer stack's timeline (`src/app/panels/layers.js`) analyses each layer as it sounds (re-pitched, reversed,
stretched, at the mix rate) with `phPartDoc`, as a sound effect at 100 curve columns per second, so the documents combine. Its folder
views, measures and search call Playhead's `combine`, `align`, `measureParts` and `arrange` on those documents: no
audio is analysed again when a clip moves. Align hits and the low-end option are DSP (`layering.js`) and work with
Playhead off.

## Modules and the Picture tab

A module (`src/modules/<name>/`) is a tool with its own tab that uses the app only through the host interface
(`src/app/host.js`): the library (look up, add, select sounds), the Generate tab's engine and settings (`generator()`,
`render()`, `vary()`), the playback context, file decoding and saving, and the DOM helpers. ESLint forbids modules
from importing `src/app`, so a module could run in another page that provides the same host. `src/modules/index.js`
lists them; `main.js` creates a tab and pane for each and gives it the keyboard first while its tab is open.

The Picture module keeps its project in `model.js` (pure, tested) and its UI in `index.js`:

- **Timeline:** one canvas for the ruler and markers, the guide row and one row per track, next to HTML track heads
  (name, volume, mute, solo) of matching heights. A view window (`t0`, `t1` seconds) zooms and scrolls.
- **Playback:** the guide and each track (its items mixed by `mixTrack()` at the guide's rate, cached by the items and
  sound versions) play as buffer sources through gain nodes, so mute, solo and the Both / Guide / Design switch act
  live. The muted video element starts with the audio and is moved back when it drifts more than 120 ms.
- **Generate into the picture:** Hits at markers renders the current engine once per marker with a new seed (and
  nudged settings); Fill selection renders a Texture as long as the range, or a Reaction whose drive is the picture's
  motion (`motionCurve()` of 32x18 grey frames read at 15 per second from a second video element) or the guide's
  level. Results go into the library under the scene's group.
- **REAPER:** `reaperExport()` plans the .rpp (Picture track with the video and its audio off, Guide track, the tracks,
  markers, the selection as a region) and the files; the UI writes them into a folder (File System Access) or a zip.
  `reaperImport()` reads an .rpp with `readRpp()` (`src/io/rpp.js`), finds each file among the picked ones by path or
  name, and `itemAudio()` cuts what each item plays (offset, length, reverse, fades).

## Saving

`saveBytes()` in `src/app/files.js` downloads via a temporary link. When the page runs inside a Claude artifact
(`window.claude` exists), it uses the platform `downloads` capability instead, which only accepts certain extensions, so
WAVs are wrapped in a zip there.

## Performance

All processing runs on the main thread. Typical game sounds (under 10 s) process in tens of milliseconds. Long files
(minutes) will block the UI; moving `processChain` and the morph modes into a Web Worker is on the roadmap.
