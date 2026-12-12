# Changelog

All notable changes to this project are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.13.0] - 2026-12-12

### Added
- **Picture tab: sound to picture.** Open a video (or press Work to picture in the video import dialog) and it plays
  above a timeline. Its own sound is the guide track, with volume, mute and solo, and a listening switch (Both,
  Guide, Design; key G) to compare the design with the original at matching level. Below it go tracks of placed
  sounds, each with volume, mute and solo; drag sounds along the timeline (they snap to markers, the playhead, the
  selection and other sounds; Alt turns snapping off), nudge them with the arrow keys, set their level, remove them.
  Press M while the picture plays to mark each hit, I and O to select a range. Ctrl+wheel zooms, Shift+wheel scrolls,
  Ctrl+Z undoes. Playback follows the audio clock and keeps the picture in step.
- **Generate into the picture,** with the Generate tab's current engine and settings: Hits at markers renders one
  sound at every marker (in the selection, or all), each a slightly different take, on a new track. Fill selection
  renders a Texture for the length of the selected range, or a Reaction that follows the picture's motion (how much
  the image changes from frame to frame) or the guide sound's level over it. New take renders a placed sound again
  with a new seed, in the same place. Generated sounds go into the library under one group per scene.
- **REAPER projects.** Save for REAPER writes the scene as a REAPER project: the .rpp with a Picture track (the video,
  its audio switched off), the Guide track at its volume, mute and solo, every track and sound in place with its level,
  the markers, and the selection as a region named Selection. The video and every sound (as WAV in its own format,
  nothing converted) sit next to the .rpp in one folder, so the paths read the same on Windows, macOS and Linux. In
  Chrome and Edge the folder is written directly; elsewhere, or by choice, it comes as a zip with that folder inside.
  The video can be left out (and is left out of zips over 1 GB); the toast then says where to copy it.
- **Open REAPER projects:** pick the project's folder, its zip, or the .rpp with its files. Tracks, items (start
  offset, length, reverse, fades and volume), markers, regions and the video come in; files are found by their path or
  their name, so absolute paths from another computer work. What could not be kept is listed: missing files, changed
  playback rates (played at normal rate), muted items, MIDI.
- **Modules:** larger tools in their own tab that use the app only through a small host interface
  (`src/app/host.js`), so they can later become apps of their own. The Picture tab is the first; ESLint keeps modules
  from importing the app. See AGENTS.md, "Add a module".
- `src/io/rpp.js` reads and writes REAPER project files (tested on a project shaped like REAPER's own output), and
  `unzip()` in `src/io/zip.js` reads stored and deflated zips.
- Each published GitHub release gets the offline file `sfx-workbench.html` attached, built and checked from the
  release's tag (`.github/workflows/release.yml`). For a release made before this workflow, run it by hand with the tag.
- DOI for all versions, 10.5281/zenodo.25106102, in `CITATION.cff` and the README (badge and citation).

## [0.12.0] - 2026-12-11

### Added
- Zenodo metadata (`.zenodo.json`): creator with ORCID, licence, keywords and description for the archived releases.
  A test keeps it, `CITATION.cff`, `package.json` and the README consistent.
- **Sound from video:** MP4, MOV, M4V, WebM and MKV files can be imported like sounds (file picker, drag and drop,
  Folders view). A dialog plays the video above the waveform of its sound: drag to select, or press I and O while it
  plays, add selections as takes (T), and import the takes, the selection or the whole sound. Space plays and pauses,
  Esc closes. Sound the browser cannot decode gets a plain reason: AC-3, E-AC-3, DTS and TrueHD (export WAV or AAC
  instead), a video without a sound track, files over 2 GB. A video with several sound tracks is named in the message,
  since the browser decodes only one.
- `probeMedia()` (`src/io/probe.js`) reads the header of MP4/MOV, WebM/MKV, MP3, Ogg, FLAC and AAC files: container,
  codec, sample rate, channels, sound and video tracks. Tested on real files made with ffmpeg
  (`tests/fixtures/media`).
- **Metadata stays with a sound:** WAV files keep their Broadcast WAV (bext), iXML, XMP and INFO chunks: the recording
  date and time, description, project, take, notes and keywords that field recorders, Ballistic Foley Lab and Kurator
  write. Everything made from a sound and saved (output, source, variations, takes, loops, layers, accents) carries its
  source's metadata, with a line for this save added to the bext coding history, the iXML sample rate set to the file's,
  and SFX Workbench as the XMP creator tool. Kurator, Soundminer or REAPER then sort a result with the recording it came
  from. Hover a sound in the library to see its date, project and keywords; loading says what it keeps.
- **Sounds from other pages of this site:** the Ballistic Foley Lab (https://eigensoundlab.github.io/ballistic/) can send
  a sound here with Send to SFX Workbench. It opens SFX Workbench in another tab, or uses the one it opened before, and
  the sound arrives as a 32-bit float WAV in a collapsible "Ballistic Foley Lab" group in the library. Sent with stems,
  the separate layers come too and go into the layer stack, unless the stack holds something you built; then it is
  kept, and a Layers button next to the sound loads the stems when you want them. Only pages on the same site can send;
  everything stays in the browser.
- **Library groups:** sounds that arrive together can sit under one row you can open and close. Selecting a sound
  opens its group.
- **Kurator link:** Kurator (a local asset manager, 0.19.1 or newer) can send sounds here: Send to SFX Workbench on
  sounds, or New sounds in SFX Workbench on a folder, tag or project. They load into the library, marked "kurator", and a
  Kurator box shows where saved sounds go. While it is set to "To Kurator", every save button sends new files to Kurator
  instead of downloading them: output, source, variations, slices and loops, sets as single files. Kurator saves them into
  the folder chosen there, never over another file, tagged SFX Workbench plus the project or tags of the view, with the
  sound they were made from as their source. "As download" switches back; × disconnects. The link travels in the part
  of the address after #, which is never sent to the web server, and is removed from the address bar. Only a Kurator on
  this computer is accepted, and Kurator answers only this site. Chrome and Edge ask once whether the site may connect
  to apps on this device. Safari does not allow it. A reload keeps the link and loads the sounds again.
- **Playhead demo set** (in the library, with Playhead analysis on): the example sounds finished with Playhead, as a
  starting point and a show of what it does. An impact layered from the gunshot (body), the metal hit (transient) and
  a sub drop, from a rough placement to the arrangements Playhead's search finds for punch, size and clarity (scores
  0.61 to 0.76, 0.73 to 0.82 and 0.70 to 0.82), with the punchy one set as the layer stack to take further; and
  Playhead's tools on the examples: the metal hit de-harshed and with reverb on its tails, the footsteps levelled, the
  gunshot's hits driven, the servo's tails widened. The sounds carry a "demo" tag. About 5 s to make.

### Changed
- Compressed sound (MP3, Ogg, FLAC, AAC, M4A and the sound of videos) is decoded at its own sample rate. It used to be
  resampled to the playback device's rate, so a 44.1 kHz MP3 came in at 48 kHz on most computers.

## [0.11.0] - 2026-11-07

### Added
- Time stretch can keep every attack: only the sound between the hits stretches, the first 30 ms (adjustable) after each
  onset is copied as it is, and each hit lands where the stretched rhythm puts it (onset × length). A plain stretch
  smears or doubles hits, moves them by tens of milliseconds at large ratios and loses some when shrinking hard; the joins
  go through the source's own samples, so they do not click. With Playhead on, the attacks are Playhead's onsets and
  events while the stretch comes before any speed change in the chain; otherwise they are found by the built-in
  detector (`stretchAttacks` in `stretch.js`).
- Layer stack: each layer has a length (×0.25 to ×8), set with its slider or by dragging the clip's right edge in the
  timeline (snapping to the other layers' starts and onsets). It keeps every attack, so a bed or ambience can be
  stretched under the hits or tightened to them, and the layers' Playhead analyses follow.
- Bypass beside Clear chain: hear the source without the effect chain (finishing stays) and keep the chain. It is the
  same switch as "Effects on" in the output lane and the B key; a bypassed chain is dimmed.
- Save source WAV, before Save output WAV: the selected sound as the source lane shows it, with your edits, without
  effects or finishing (the format, sample rate and peak ceiling still apply).

### Changed
- `processChain(snd, chain, ctx)` passes what is known about the source (`ctx.onsets`) to each effect while the timing is
  still the source's. `layerOnsets` moved from `layering.js` to `stretch.js` (same export).
- Playhead core 0.3.0 (see `src/vendor/README.md`). A layer that starts with sound used to be predicted up to 2 dB too
  loud and 20 to 60 ms early at its peak, which skewed Find arrangements; Playhead now analyses a file as heard in
  silence, and its check on 175 mixed arrangements finds the peak level within 0.2 LU and the search's ranking matching
  the mixes' (median Spearman 0.92 to 0.95). The Playhead view gains two looks for sound effects: "Modulation
  spectrogram" (how fast the level pulses, from tremolo and flutter to roughness: engines, rotors, growls, buzzes) and
  "Curve rhythms (scalogram)" (the periodic patterns in a sound's onset strength).

## [0.10.0] - 2026-11-07

### Added
- The layer stack as a timeline, now its default view (the sliders stay one click away): one lane per layer with a clip
  to drag, snapping to the other layers' clip starts and onsets (Alt moves freely; arrow keys move by 1 ms, Shift by
  10 ms), and the mix on a folder lane above, as in a DAW. Each layer has mute, solo, polarity and reverse buttons and
  its offset, gain, pitch and pan; "Play layers" plays the mix from where you click.
- Align hits: each layer's strongest hit shared with the loudest layer is lined up to the sample, with the polarity
  that makes it add (compared in the low band when both carry low end there). A layer moves only when that makes the
  hit at least 1 dB stronger, so flams that are a choice stay.
- Low end: the bounce can sum the layers' low end in phase (below 120, 200 or 300 Hz), the way Fold to mono lines up
  two channels. It only repairs cancellation between layers: the low band ends up no weaker than the plain sum and no
  stronger than the layers' power sum.
- With Playhead analysis on, the folder lane shows the layers' combined Playhead (from their analyses, without
  analysing the mix, so it follows every move), each layer's share of the energy, the loudest layer in each band, or the
  bands two layers share (fading where they are panned apart), with measures of the whole: rise time, how many layers
  start together, focus, tail, shared bands, spectral coverage.
- Find arrangements (Playhead on): Playhead tries some 500 offsets and gains of the layers in a fraction of a second and
  offers the best six that differ, for a punchy, big (cinematic) or clean result. Each can be played and used, and
  "Back to the arrangement before" undoes it. The loudest layer stays; the others move up to 250 ms and −6 to +3 dB.

### Changed
- Playhead core with combining and arranging (Playhead 0.2.0 plus unreleased changes; see `src/vendor/README.md`).
- `layerMix` moved from `morph.js` to the new `layering.js`, with polarity per layer and the low-end option.

## [0.9.0] - 2026-11-05

### Added
- Three Playhead tools for levels and channels. Level the events evens out how loud the events are (footsteps, impacts,
  a burst of shots) with one gain per event, so attacks and decays keep their shape and the background does not pump
  as it does under a compressor. Fold to mono lines up the channels' phase per frequency before summing and keeps the
  level per channel; each attack is folded with its own delay between the channels, and the report names the bands
  and events that a plain average (To mono, Finishing) would cancel. Widen the tails adds width only after the
  attacks, with the lows centred; the result folds back to the original exactly.
- Two Playhead looks for sound effects, Sound character (onset strength, harshness, impulsiveness) and Hits and
  surprise (with spectral surprise instead of impulsiveness).

### Changed
- Playhead 0.2.0 (the released build of the core used since 0.6.0).

## [0.8.0] - 2026-11-05

### Added
- Three Playhead tools that no EQ can copy, because they follow the sound's events: reverb on the tails (a reverb fed
  only from each hit's peak to the end of its decay, so the attacks stay dry; it adds the tail at the end), drive the
  hits (saturation on the attacks, bodies or whole events, held at the original level so only the harmonics change)
  and ring time (each event rings longer or shorter relative to its own peak, optionally more in the high partials).

### Changed
- Newer Playhead build: the impulsiveness curve now peaks at the impulses instead of rising half a window before them;
  onset strength is a new curve; beats and bar lines are easier to see in the Playhead view; two music looks (Music
  overview, Hits and pulse), disabled for sound effects.

## [0.7.0] - 2026-11-05

### Added
- Playhead looks: with the Playhead view on, a look bar above the source lane chooses what the strip shows, from
  Playhead's ready-made looks (Automatic, Waveform only, Spectrogram, Events, Separate lanes, Curves as waveforms,
  Curves over the waveform, Horizon lanes, Waveform as loud as it sounds, and the music looks) or a pasted look code
  from the Playhead lab's composer. Looks a sound cannot use (Structure needs music, for example) are disabled for it.
  The choice is remembered; the legend under the menu says what is drawn.
- "Tell us if this look helps": a link to a short feedback form in the Playhead repository, with the look filled in.
- Playhead tools in the Effects tab (with Playhead analysis on): de-harsh and attack and body, from Playhead's effects
  bench. They run on the selected source sound and add the result to the library, keeping its sample rate, channel
  count and length, with a short report of what changed.

### Changed
- The Playhead build in `src/vendor/` adds looks, lanes, a spectrogram layer and the tools (see its README).
- The Playhead view's legend moved from the canvas to the look bar.

## [0.6.0] - 2026-11-04

### Added
- Optional Playhead analysis ([Playhead](https://github.com/eigensoundlab/playhead), vendored in `src/vendor/`). A
  "Playhead analysis" switch next to the Display buttons turns it on; it is off by default and remembered in the
  browser. While it is off nothing is analysed and no tool changes, so every result can be compared with and without
  it (same settings, same seed). When on:
  - **Playhead view** for the source and output lanes: the waveform faint where the sound is calm and strong where it
    is harsh, Playhead's activity curve and its events. Source and output side by side show what the chain changed.
  - **Accents:** "Events from" switches the "Each transient" and "Reference rhythm" anchors between the built-in
    transients and Playhead's events. The detector not in use stays marked as outlines and a chip counts both.
    Variations keep the built-in transients, which they detect again on each pitched or stretched file.
  - **Generate check:** every generated sound is measured (events and their type, decay and material class, time
    arrow, burstiness, impulsiveness). For Impact hits the decay that the engine's damping law predicts is shown next
    to Playhead's measurement.
  - Playhead curves (loudness, activity, arousal, harshness, surprise) as drives for the Reaction engine and as
    paths for spectral morph and granular weave.
- Reaction engine in the Generate tab (action and reaction): the selected library sound is the action and a medium
  responds to it: gravel, dry leaves, debris, water, air, sparks or a force field. The medium's event rate, level and
  brightness follow the action's level (or a Playhead curve) after a delay, above a threshold, and settle with their
  own inertia; the action can be mixed in. The preview draws the action and the medium's response. 8 types such as
  Through gravel, Water wake, Air wake and Friction sparks.
- Spectral morph and granular weave: "Amount over time" can follow A's level instead of an even ramp ("start" when A is
  quiet, "end" when it is loud), or a Playhead curve of A.
- DSP: `reactionGen`, `reactionControl`, `levelCurve`, `normalizeCurve` (`src/dsp/reaction.js`), `morphAmount`;
  `textureGen` accepts an event-rate envelope (`rateEnv`); `renderAccents` accepts `events` and `refEvents` that
  replace the built-in transients.

### Changed
- The engine switch in the Generate tab wraps on narrow screens.

## [0.5.0] - 2026-10-30

### Added
- Resynth engine in the Generate tab (modal resynthesis): measures the resonant modes of a recorded hit (frequency,
  level and decay time of each, by spectral peak picking and decay fitting) and rebuilds it as a physical object.
  Reshape it (size, ring time, high-mode tilt, stiffness, morph towards another material's damping, dispersion), keep
  some of the original attack, and strike, scrape, roll, bounce or break it with the Impact engine's causes and
  aftermath. A mode view shows measured and reshaped modes. 13 types such as Bigger and darker, Turn to glass, Drop
  it, Break it and Blaster from it.
- Accent transfer: choose a reference sound in the Accents tab. "Reference rhythm" places accents at the reference's
  events relative to this sound's peak (optionally scaled to its length); the "Reference audio (graft)" kind
  transplants the reference's own events. Variations use the reference too.
- Accent refinements: duck the sound under an accent, pan each accent (a mono result becomes stereo), tune to the
  pitch at the anchor ("Match the pitch at that point"), and a chance per accent so variations differ.
- 8 new accent recipes (Transfer, Refinements).
- Version number in the footer, checked against package.json by a test.

## [0.4.0] - 2026-10-30

### Added
- Accents tab: context-aware accent generator. It analyses the selected sound's structure (onset, attack and peak,
  body, tail, end, every transient, pitch or strongest resonance, brightness, noisiness) and adds up to four accents
  at structural points: start, peak, every transient, tail, end, a position or the selection start, with an offset.
  Twelve kinds: impact hit, resonant ring and dispersion zap driven by the sound itself, sub thump, reverse swell and
  whoosh lead-ins, back slap, stutter, debris settle, shell drop, mechanical click, sparks. Accents can match the
  sound's pitch (or a fifth or octave from it), pick a material from its brightness and follow its loudness.
- 22 accent recipes for weapons, impacts, devices and sci-fi, UI and pickups.
- Variations option "Add the accents from the Accents tab", with small random changes per file.

### Changed
- AGENTS.md line wrapping.

## [0.3.0] - 2026-10-26

### Added
- Recorder in the library rail: raw input without browser voice processing, input and channel choice, level meter,
  start when sound arrives (150 ms pre-roll), stop after silence and re-arm for the next take, clip warning.
- Folders view: pin working folders (kept between visits in Chrome and Edge), browse subfolders, filter, preview with
  arrow keys, add to the library with Enter or double-click. Folder upload fallback for other browsers.
- AIFF and AIFF-C import (PCM, little-endian 'sowt', 32/64-bit float).
- Generate tab engines. **Impact**: physical modal model built as cause (hit, scrape, roll, crack), object (11
  materials, 7 shapes, size, ring time, strike position, irregularity, dispersion) and aftermath (bounces, roll out,
  debris, rumble), with 21 types such as ammo shell drop, coin drop, glass shatter, wall collapse, ice crack and
  blaster wire. **Texture**: particles, sparks, electric arc, fire, liquid bubbles, rain, wind, energy fields and
  rumble, with 20 types. Synth stays as before.
- "Add as layer" in the Generate tab puts a generated sound straight into the layer stack.
- Effects: Resonator body (play any sound through a virtual object) and Dispersion / spring.
- Presets: Blaster (spring zap), Strike through metal, Knock through wood, Ring as glass, Spring reverb.
- Footer with copyright, source link and eigensound.com.

### Changed
- GitHub Actions updated to versions that run on Node 24 (checkout v7, setup-node v7, configure-pages v6,
  upload-pages-artifact v5, deploy-pages v5, upload-artifact v7).
- Parameter specs support `show: { k, in }` to show rows only for some values of a select.

## [0.2.0] - 2026-10-26

First public version.

### Added
- Editing with undo: trim, delete, silence, reverse, fades, normalize, gain, trim silence, to mono.
- Effect chain with 21 effects, including time stretch (WSOLA, phase vocoder, smear), pitch shift that keeps length,
  EQ, noise reduction and loudness.
- 46 presets in six categories; user presets saved in the browser; Mutate and Back.
- Compare (B) switches effects on and off during playback.
- Variations with seeded randomization and a file-name pattern.
- Combine and morph: layer stack, spectral morph, cross-synthesis, convolution, envelope transfer, ring multiply,
  granular weave.
- Procedural generator with 12 sound types.
- Take splitting, seamless loops and start/loop/stop sets.
- Finishing: loudness target, channels, trim, DC removal, de-click, peak ceiling; applied to everything saved.
- Waveform and spectrogram views; light and dark themes.
- WAV import/export keeping sample rate, channels and bit depth; zip for multi-file saves.
- Single-file offline build, tests, CI and GitHub Pages deployment.

[Unreleased]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.13.0...HEAD
[0.13.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/eigensoundlab/SFXWorkbench/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/eigensoundlab/SFXWorkbench/releases/tag/v0.2.0
