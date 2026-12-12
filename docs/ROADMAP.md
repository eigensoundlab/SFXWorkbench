# Roadmap

Ideas ranked roughly by value for game sound work. Open an issue before starting a large item.

## Next

- **Installable and offline (PWA):** web manifest and service worker so the site works without a connection and can be
  installed as an app.
- **Web Worker processing:** move `processChain`, morphing and variations off the main thread; show progress for long
  files.
- **Save into working folders:** write outputs and variations straight into a pinned folder (File System Access, read-write).
- **Batch processing:** apply the current chain and finishing to many files at once and save them as one zip.
- **Preset import/export:** share chains as JSON files.
- **WAV metadata:** keep and write `smpl` loop points and `cue` markers, so loops built here loop in engines and samplers
  without extra setup.

## Picture and layout

- Picture, next steps: trim and fade handles on placed sounds; hits whose level follows the picture's motion at each
  marker; markers found from the picture (cuts, sudden motion) and from the guide's transients; item playback rate and
  pitch; REAPER regions kept as regions; Nuendo / Pro Tools exchange (AAF or OTIO) if there is demand.
- Layout options for big screens: the deck and a module side by side, wider timelines, a layout switch that is
  remembered. Modules make it easier, since a module's pane can sit beside the deck instead of in a tab.

## Sound design

- Layer stack, next steps: trim and fade handles on clips and zoom; share the band each layer owns (a dynamic EQ that
  turns the other layers down a few dB where one owns the band, by role: sub, body, transient, tail); duck by events
  (a tail dips at each hit of another layer); balance by share (gains that give each layer a set share of the energy,
  saved per sound type); variations that jitter offsets and gains while the whole stays within a tolerance; arrangement
  goals tested by listening.
- Playhead integration, next steps: run the analysis in a Web Worker; envelope transfer and the Reaction engine driven
  by several curves at once (level for loudness, harshness for brightness, activity for density); accent recipes
  suggested from Playhead's event types; decay check for short, damped hits (plastic, stone, rubber), which Playhead
  does not measure yet.
- Accents, next steps: accents that follow a continuous pitch glide, transfer of the reference's levels over time
  (not only its events), automatic recipe suggestions from the analysis.
- Modal resynthesis, next steps: measure several hits of one object at different positions to learn real mode shapes;
  a residual noise model instead of the raw attack; save measured objects as presets.
- Transient / tail split: export attack and tail as separate files so the engine can mix tails by environment.
- Perspective set: render close, mid and distant versions of a sound (level, air absorption, early reflections).

- Formant-preserving pitch shift for voices and creatures.
- Phase-locked phase vocoder (Laroche–Dolson) for cleaner spectral stretch.
- Spectral freeze and spectral blur effects.
- Per-variation random chain parameters (randomize selected effect params within ranges, not just pitch and tone).
- Doppler / pass-by tool with distance-based level and air absorption.
- More physical models: Karplus-Strong strings and plucks, friction (bowed / squeaking) with a stick-slip oscillator,
  hollow tube resonance (Helmholtz) for whooshes and bottles, contact between two bodies (both resonate).
- Measured material data (modal analysis of real recordings) to replace hand-tuned loss factors.
- Event designer: chain a cause and several effects on a timeline (for example trigger, shot, shell drop, tail), with
  variations of the whole chain.
- Texture looping: render textures as seamless loops directly.

## Workflow

- Undo history for chain and finishing changes, not only source edits.
- Recorder: input gain trim and monitoring, take list with keep/discard, punch-in on a selection.
- Multiple selections and markers; export markers as slices.
- True-peak meter and per-category loudness profiles (UI, weapons, foley).
- Naming templates for engines and middleware (Unity, Unreal, Godot, FMOD, Wwise).
- Project save/load (library + chains) to a single file.
- Keyboard shortcut overlay.

## Engineering

- JSDoc types on all public DSP functions and `checkJs` in CI.
- Browser smoke test in CI (Playwright) for every tab.
- Golden-file tests for presets (render fingerprints) to catch accidental sound changes.
