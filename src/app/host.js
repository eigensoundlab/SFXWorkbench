// SPDX-License-Identifier: Apache-2.0
/**
 * The host interface: everything a module (src/modules/) may use of the app. Modules get this object in init() and
 * import nothing from src/app (ESLint enforces it), so a module can later run in another app that provides the same
 * interface. Keep it small: add a member when a module needs it, not before.
 */
import * as D from '../dsp/index.js';
import { $, h, playIcon, toast } from './dom.js';
import { S, byId, cur, newSound } from './state.js';
import { tokens } from './draw.js';
import { ctx, stop } from './audio.js';
import { addSound, select, renderLibrary } from './library.js';
import { decodeFile, saveBytes, inViewer, MEDIA_EXT } from './files.js';
import { ENGINES, engineSpecs } from '../config/generator.js';
import { nudge } from './controls.js';
import { setPictureHandler } from './videoimport.js';
import { measureSelected } from './panels/generate.js';

const SR = 48000;
let openTab = () => {};

export const host = {
  /* ---------- page ---------- */
  h, $, toast, playIcon,
  /** Theme colours for canvases (re-read on every draw, so theme changes show). */
  tokens,
  /** Switch to a tab by id ('fx', 'gen', or a module's id). */
  openTab: id => openTab(id),
  /** True inside the Claude viewer, where only downloads through the platform work. */
  inViewer,

  /* ---------- library ---------- */
  /** A library sound by id: { id, name, sr, ch, bits, isFloat, chunks, ver }, or null. */
  sound: id => byId(id),
  /** The sound selected in the library, or null. */
  selected: () => cur(),
  /** Add a sound to the library. group: the collapsible library row it goes under. Returns the new sound. */
  addSound({ name, sr, ch, bits = 24, isFloat = false, origin = 'generated', group = null, chunks = null }) {
    const s = newSound(name, sr, ch, bits, isFloat, origin);
    if (group) { s.group = group; S.libOpen[group] = S.libOpen[group] ?? false; }
    if (chunks && chunks.length) s.chunks = chunks;
    return addSound(s);
  },
  select,
  refreshLibrary: renderLibrary,

  /* ---------- audio ---------- */
  /** The playback AudioContext (shared with the rest of the page). */
  audioContext: () => ctx(),
  /** Stop the page's own playback (output, source, previews). */
  stopPlayback: () => stop(),

  /* ---------- files ---------- */
  /** Decode a sound or video file as the library importer does (native sample rate, readable errors). */
  decodeFile,
  /** Save bytes as a download (or through the Claude viewer). */
  saveBytes,
  MEDIA_EXT,
  /** A WAV of a library sound in its own format, with its metadata, nothing converted. */
  wavBytes: s => D.encodeWav(s.ch, s.sr, s.isFloat ? 32 : s.bits, s.isFloat, D.carryMeta(s.chunks, { sr: s.sr, channels: s.ch.length, bits: s.isFloat ? 32 : s.bits, isFloat: s.isFloat })),
  /** Show "Work to picture" in the video import dialog; fn(file, decoded) gets the video. */
  onVideo: fn => setPictureHandler(fn),

  /* ---------- generators ---------- */
  /** What the Generate tab is set to: { engine, engineName, type, params } (Resynth includes its measurement). */
  generator() {
    const e = S.gEngine;
    if (ENGINES[e].measure && !S.gMeasured) measureSelected(true);
    const params = { ...S.gParams[e] };
    if (ENGINES[e].measure) params.measured = S.gMeasured;
    return { engine: e, engineName: ENGINES[e].name, type: S.gTypes[e] || null, params };
  },
  /** Render an engine at 48 kHz: { sr, ch }. */
  render(engine, params) { return { sr: SR, ch: D[ENGINES[engine].render](params, SR) }; },
  /** A slightly different take: every numeric setting nudged by `amount` (0..1) within its range; seed kept. */
  vary(engine, params, amount = 0.06) {
    const p = { ...params };
    for (const sp of engineSpecs(engine)) if (!sp.type && sp.k !== 'seed' && typeof p[sp.k] === 'number') p[sp.k] = nudge(sp, p[sp.k], amount);
    return p;
  },
};

/** Called once by main.js with its tab switcher. */
export function bindHost({ setTab }) { openTab = setTab; }
