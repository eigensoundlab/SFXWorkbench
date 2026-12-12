# SFX Workbench

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25106102.svg)](https://doi.org/10.5281/zenodo.25106102)

A fast, browser-based workbench for game sound effects. Record, cut, reverse, re-pitch, stretch, generate, vary, morph,
slice and loop sounds, then save WAV files at the source's sample rate and bit depth. Everything runs locally in your browser;
no audio is uploaded.

**Use it:** https://eigensoundlab.github.io/SFXWorkbench/
**Offline copy:** download [`sfx-workbench.html`](https://eigensoundlab.github.io/SFXWorkbench/download/sfx-workbench.html)
and open it in any modern browser.

## Features

- **Record** from a microphone or interface: raw input, native sample rate, sound-activated start with pre-roll,
  automatic stop after silence so you can perform take after take.
- **Sound from video:** import MP4, MOV, WebM or MKV, watch it and pick takes from its sound with the mouse or I/O
  keys while it plays. Your phone's videos of a foley session or a capture of your game become sounds.
- **Sound to picture:** the Picture tab plays a video above a timeline with its own sound as a guide track (volume,
  mute, solo, and a Guide / Design switch for comparison) and tracks of sounds you place. Mark hits with M while it
  plays and select ranges with I and O, then generate into the picture: a hit at every marker, each a different take,
  or a texture filling a range, or a Reaction that follows the picture's motion.
- **REAPER projects:** save the scene for REAPER, video and sounds included, as a folder (Chrome, Edge) or a zip, and
  open the .rpp there. Open REAPER projects here too, from their folder or zip.
- **Folders:** pin your sound library folders, browse and preview with the arrow keys, add with Enter. WAV, AIFF, FLAC,
  MP3, OGG and more.
- **Kurator link:** in [Kurator](https://github.com/eigensoundlab/kurator) (a local asset manager), right-click sounds
  and choose Send to SFX Workbench. They load here from any folder, tag or project, and everything you save (output,
  source, variations, slices, loops) goes back to Kurator as new files, tagged and with the sounds it was made from
  as its source. Kurator never overwrites anything. Works in Chrome, Edge and Firefox. The first time, the browser asks
  whether the page may connect to apps on this device. Safari does not allow this.
- **Editing:** trim, delete, silence, reverse, fades, normalize, gain, trim silence, to mono, with undo.
- **Effect chain** with 23 effects, including a resonator body (play a sound through virtual metal, wood or glass) and
  dispersion / spring. Also: speed/pitch with sweeps, time stretch (clean, spectral, extreme smear; it can keep every
  attack sharp, at Playhead's onsets when Playhead is on), pitch shift
  that keeps length, filter with sweep, EQ, distortion, bitcrush, noise reduction, ring modulator, tremolo,
  flanger/chorus, echo, reverb, transient shaper, compressor, gain, fades, normalize, loudness, DC removal.
- **51 presets** in six groups: weapons, power and devices, movement and foley, inventory and UI, impacts, space and
  character. Save your own chains as presets in the browser. Mutate nudges every setting a little; Back undoes it.
- **Compare:** press B (or Bypass beside Clear chain) while the output plays to switch effects on and off at the same
  position. Save source WAV saves the edited source without effects.
- **Variations:** seeded random pitch, length, volume, tone, start offset and reverse, with a file-name pattern such as
  `{name}_var{nn}`. Play all, save all as one zip.
- **Accents (context-aware):** analyses a sound's structure (attack, body, tail, transients, pitch, brightness) and
  adds accents where they belong: a mechanism click before the shot, a sub under the peak, a back slap or debris after
  the tail, a metal ring on every transient of a reload. Accents are tuned to the sound, choose a fitting material and
  follow its loudness. Transfer the event rhythm of a reference sound, or graft its events in. Ducking, panning,
  local pitch tuning and per-accent chance. 30 recipes; variations can include the accents, slightly different in
  each file.
- **Combine and morph:** layer stack, spectral morph, cross-synthesis, convolution, envelope transfer, ring multiply and
  granular weave. Spectral morph and granular weave can follow A's level (or a Playhead curve) instead of an even ramp.
  The layer stack is a timeline: drag clips on up to four lanes under a folder lane that shows the mix, line the layers'
  hits up to the sample (shift and polarity), and sum the low end in phase so layers stop cancelling. With Playhead on,
  the folder shows each layer's share, the loudest layer per band and the bands two layers share, and "Find
  arrangements" searches offsets and gains for a punchy, big or clean result. Drag a clip's right edge to stretch it:
  every attack stays sharp, so beds and ambiences can be lengthened under the hits.
- **Generate** with five engines, each with dice types to roll, mutate and refine:
  - *Impact*: a physical model built as **cause → object → aftermath**. An action (hit, scrape, roll, crack) excites a
    resonant object (11 materials, 7 shapes), followed by bounces, rolling, debris and rumble. Ammo shells, coins,
    glass shatter, wall collapse, ice cracks, blaster wires, ricochets and more.
  - *Texture*: gravel and debris, sparks, electric arcs, fire, bubbles and drips, rain, wind, energy fields, rumble.
  - *Resynth*: measures the resonant modes of a recorded hit and turns it into an editable object. Make your desk
    knock bigger, turn a pan into glass, drop it, scrape it or break it.
  - *Reaction*: action and reaction. A library sound is the action (a whoosh, a footstep, a pass-by) and a medium
    responds to it: gravel, dry leaves, debris, water, air, sparks or a force field, after a delay and with its own
    inertia.
  - *Synth*: classic one-shot synthesis in the spirit of sfxr.
  - "Add as layer" sends a generated sound straight into the layer stack to build action + effect designs.
- **Slice and loop:** split many takes in one recording at the silences; build seamless loops and start/loop/stop sets
  for looping devices.
- **Finishing on everything you save from the output:** loudness target (LUFS), mono or stereo, silence trim, DC removal, de-click
  edges, peak ceiling. Formats: source, 16/24-bit PCM or 32-bit float; any common sample rate.
- **Waveform or spectrum** display, light and dark themes, keyboard shortcuts.
- **Playhead analysis (optional):** see below.

### Playhead analysis (optional)

[Playhead](https://github.com/eigensoundlab/playhead) is an analysis library by the same author: overview curves
(loudness, activity, arousal, harshness, surprise), sound events with Schaeffer-style types, and descriptors from other
fields (spectral kurtosis, time arrow, burstiness, Klatzky decay). Turn it on with **Playhead analysis** next to the
Display buttons. It is off by default and the choice is remembered in the browser; while it is off nothing is analysed
and every tool behaves as without it, so you can compare:

| Where | Without Playhead | With Playhead |
|---|---|---|
| Source and output lanes | Wave or Spectrum | **Playhead** view in a look you choose (spectrogram, curves as waveforms, a waveform as loud as it sounds, ...) |
| Accents, "Events from" | built-in transients | Playhead events (the other set stays marked as outlines) |
| Reaction engine, "Follow" | the action's level | a Playhead curve of the action |
| Spectral morph, granular weave | even or A's level | a Playhead curve of A |
| Generate | | a check of every generated sound (events, decay and material, time arrow, burstiness) |
| Library | the synthesized examples | also the **Playhead demo set**: an impact from a rough placement to Playhead's arrangements for punch, size and clarity (the punchy one set as the layer stack), and the examples through Playhead's tools, as a starting point |
| Effects | the effect chain | also **Playhead tools**: de-harsh, attack and body, three no EQ can copy (reverb on the tails, drive the hits, ring time), level the events (no pumping, attacks untouched), fold to mono (phase lined up, cancellations reported) and widen the tails (attacks centred, mono-compatible), rendered into the library |

The look bar above the source lane picks one of Playhead's looks or takes a look code made in the
[Playhead lab](https://eigensoundlab.github.io/playhead/)'s composer, and links to a short feedback form. Telling us
which looks help (and which mislead) decides the defaults.

Switching between the two settings re-renders with everything else unchanged (same seed), so the difference you hear
is the analysis. Analysis runs in the page; a 2 s sound takes about half a second the first time and is cached.

### Keyboard shortcuts

| Key | Action |
|---|---|
| Space | Play output / stop |
| Shift+Space | Play source (selection if any) |
| B | Effects on/off (compare) |
| Esc | Stop and clear the selection |
| Delete / Backspace | Delete the selection |
| Ctrl/Cmd+Z | Undo the last edit |

In the Picture tab: Space plays and pauses the picture, M sets a marker at the playhead, I and O set the selection,
G switches between both, the guide and the design, the arrow keys nudge the selected sound (Shift for 100 ms),
Delete removes it, Home goes to the start and Ctrl/Cmd+Z undoes Picture edits.

## Development

Requires Node.js 22 or newer.

```sh
npm ci          # install dev tools (esbuild, eslint)
npm start       # dev server at http://localhost:8080
npm test        # unit and consistency tests (Node, no browser)
npm run lint
npm run build   # dist/sfx-workbench.html, the single-file offline build
npm run check   # lint + test + build, as CI runs it
```

The app has no runtime dependencies and no build step for development: `index.html` loads `src/main.js` as an ES module.
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map and data flow, [docs/DSP.md](docs/DSP.md) for the
algorithms, and [docs/ROADMAP.md](docs/ROADMAP.md) for planned work.

Working with an AI coding assistant? [AGENTS.md](AGENTS.md) has the project rules and recipes for common changes.

### Deployment

Pushing to `main` runs `.github/workflows/pages.yml`, which lints, tests, builds and publishes the site with the offline
file under `/download/`. One-time setup: repository **Settings → Pages → Source: GitHub Actions**.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Browser support

Everything works in current Chrome, Edge, Firefox and Safari. Pinned folders that persist between visits need the
File System Access API (Chrome, Edge and other Chromium browsers); other browsers open a folder for the current visit.
Recording needs a secure page (the GitHub Pages site, or `npm start` on localhost) and microphone permission.
Sound from video uses the browser's decoders: AAC, Opus, Vorbis, MP3, FLAC and PCM work in current browsers; AC-3,
E-AC-3, DTS and TrueHD do not (export the sound as WAV or the video with AAC first).
The Picture tab shows what the browser can play (H.264 MP4 and WebM everywhere; others vary); a video whose picture
cannot be shown still works with its sound. Save for REAPER writes a folder directly in Chrome and Edge and a zip in
the other browsers.

## License and citation

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 Daniel Sandner
([ORCID 0000-0002-1041-814X](https://orcid.org/0000-0002-1041-814X)).
If you use SFX Workbench in research or teaching, please cite it with the DOI
[10.5281/zenodo.25106102](https://doi.org/10.5281/zenodo.25106102), which stands for all versions (each release also
has a DOI of its own on Zenodo), or using [CITATION.cff](CITATION.cff). The optional analysis is Playhead
([source](https://github.com/eigensoundlab/playhead), Apache-2.0, [DOI
10.5281/zenodo.23932625](https://doi.org/10.5281/zenodo.23932625)), included as `src/vendor/playhead-core.mjs`.