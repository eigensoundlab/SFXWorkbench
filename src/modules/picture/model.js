// SPDX-License-Identifier: Apache-2.0
/**
 * Picture module, pure part: the project (a video, its own sound as the guide track, tracks of placed sounds, markers),
 * the mix for playback, the motion curve of the picture, undo snapshots, and the mapping to and from REAPER projects.
 * No DOM and no Web Audio, so all of it runs in Node tests. Times are in seconds, gains in dB, sounds are referenced
 * by library id and looked up through `soundOf(id)` ({ name, sr, ch, bits, isFloat, chunks }).
 */
import * as D from '../../dsp/index.js';
import { writeRpp, readRpp, rppBaseName } from '../../io/rpp.js';

let nid = 1;
const newId = () => nid++;

/** An empty project. guide: the video's own sound { sr, ch, gain, mute, solo } or null. */
export function newProject(name = 'Picture') {
  return { name, video: null, guide: null, tracks: [], markers: [], sel: null, cursor: 0, selTrack: null, selItem: null, listen: 'both' };
}

export function addTrack(P, name) {
  const t = { id: newId(), name: name || `Track ${P.tracks.length + 1}`, gain: 0, mute: false, solo: false, items: [] };
  P.tracks.push(t);
  return t;
}

/** Place a sound: { snd (library id), pos (s), gain (dB), gen (how it was generated, for New take) }. */
export function addItem(track, { snd, pos = 0, gain = 0, gen = null }) {
  const it = { id: newId(), snd, pos: Math.max(0, pos), gain, gen };
  track.items.push(it);
  track.items.sort((a, b) => a.pos - b.pos);
  return it;
}

export function findItem(P, id) {
  for (const track of P.tracks) { const item = track.items.find(i => i.id === id); if (item) return { track, item }; }
  return null;
}

export function removeItem(P, id) {
  const f = findItem(P, id);
  if (!f) return false;
  f.track.items.splice(f.track.items.indexOf(f.item), 1);
  if (P.selItem === id) P.selItem = null;
  return true;
}

export function removeTrack(P, id) {
  const i = P.tracks.findIndex(t => t.id === id);
  if (i < 0) return false;
  P.tracks.splice(i, 1);
  if (P.selTrack === id) P.selTrack = null;
  return true;
}

/** Add a marker at t (one within 5 ms of an existing marker is not added twice). Returns the marker. */
export function addMarker(P, t, name = '') {
  const near = P.markers.find(m => Math.abs(m.t - t) < 0.005);
  if (near) return near;
  const m = { id: newId(), t: Math.max(0, t), name };
  P.markers.push(m);
  P.markers.sort((a, b) => a.t - b.t);
  return m;
}

export const soundDur = snd => (snd ? D.len(snd.ch) / snd.sr : 0);

/** The end of everything in the project: the picture, the guide, every item and marker. */
export function projectEnd(P, soundOf) {
  let end = Math.max(P.video && P.video.dur ? P.video.dur : 0, P.guide ? soundDur(P.guide) : 0);
  for (const t of P.tracks) for (const it of t.items) end = Math.max(end, it.pos + soundDur(soundOf(it.snd)));
  for (const m of P.markers) end = Math.max(end, m.t);
  return end;
}

/**
 * What can be heard, from mute, solo and the listening mode ('both', 'guide' for the guide alone, 'design' for the
 * tracks alone): { guide: bool, tracks: { [id]: bool } }. Any solo means only soloed parts are heard.
 */
export function audible(P) {
  const parts = [...(P.guide ? [P.guide] : []), ...P.tracks];
  const soloed = parts.some(x => x.solo);
  const on = x => (soloed ? x.solo : !x.mute);
  const tracks = {};
  for (const t of P.tracks) tracks[t.id] = P.listen !== 'guide' && on(t);
  return { guide: !!P.guide && P.listen !== 'design' && on(P.guide), tracks };
}

/**
 * One track's items mixed to stereo at rate sr, from 0 to its last item's end (n samples when given).
 * resampled(snd, sr) may cache conversions; by default sounds are resampled here.
 */
export function mixTrack(track, soundOf, sr, n = null, resampled = null) {
  const conv = resampled || ((s, r) => (s.sr === r ? s.ch : D.resample(s.ch, s.sr, r)));
  if (n == null) n = Math.ceil(Math.max(0, ...track.items.map(it => it.pos + soundDur(soundOf(it.snd)))) * sr);
  const out = [new Float32Array(n), new Float32Array(n)];
  for (const it of track.items) {
    const s = soundOf(it.snd);
    if (!s || !D.len(s.ch)) continue;
    const ch = D.mapChannels(conv(s, sr), 2), g = D.dbToLin(it.gain || 0), at = Math.round(it.pos * sr);
    for (let c = 0; c < 2; c++) {
      const src = ch[c], dst = out[c];
      for (let i = 0, m = Math.min(src.length, n - at); i < m; i++) dst[at + i] += src[i] * g;
    }
  }
  return out;
}

/**
 * How much the picture moves, from small grey frames taken at `rate` frames a second: the mean absolute change of each
 * pixel from the frame before, lightly smoothed and scaled to 0..1 between its 5th and 95th percentiles (the same
 * scaling as the Reaction engine's other drive curves).
 * @param {Uint8Array[]|Float32Array[]} frames luminance, one value per pixel, all the same size
 * @returns {{ values: Float32Array, rate: number }}
 */
export function motionCurve(frames, rate) {
  const n = frames.length, raw = new Float32Array(n);
  for (let k = 1; k < n; k++) {
    const a = frames[k - 1], b = frames[k];
    let s = 0;
    for (let i = 0; i < b.length; i++) s += Math.abs(b[i] - a[i]);
    raw[k] = s / Math.max(1, b.length);
  }
  if (n > 1) raw[0] = raw[1];
  const sm = new Float32Array(n);
  for (let k = 0; k < n; k++) sm[k] = (raw[Math.max(0, k - 1)] + 2 * raw[k] + raw[Math.min(n - 1, k + 1)]) / 4;
  return { values: D.normalizeCurve(sm), rate };
}

/** Luminance (Rec. 601) of an RGBA image, one byte per pixel: what motionCurve compares. */
export function luma(rgba) {
  const n = rgba.length >> 2, y = new Uint8Array(n);
  for (let i = 0; i < n; i++) y[i] = (rgba[4 * i] * 77 + rgba[4 * i + 1] * 150 + rgba[4 * i + 2] * 29) >> 8;
  return y;
}

/** A snapshot of what an edit can change, for undo. */
export function snapshot(P) {
  return JSON.stringify({ tracks: P.tracks, markers: P.markers, guide: P.guide ? { gain: P.guide.gain, mute: P.guide.mute, solo: P.guide.solo } : null });
}
export function restore(P, snap) {
  const s = JSON.parse(snap);
  P.tracks = s.tracks; P.markers = s.markers;
  if (P.guide && s.guide) Object.assign(P.guide, s.guide);
  if (P.selItem && !findItem(P, P.selItem)) P.selItem = null;
  if (P.selTrack && !P.tracks.some(t => t.id === P.selTrack)) P.selTrack = null;
}

/* ---------- REAPER ---------- */

/** A file name every system accepts, keeping the extension. */
export function fileSafe(name) {
  const s = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  return s.slice(0, 120) || 'untitled';
}
const stem = name => String(name).replace(/\.[^.]+$/, '');

/**
 * Plan a REAPER project from the picture project. Everything sits in one folder next to the .rpp (no subfolders, so
 * the paths read the same on Windows, macOS and Linux): the video file as it is, the guide sound and each placed sound
 * once as WAV in its own format.
 * Tracks: Picture (the video, its audio switched off), Guide (the video's sound, at its volume, mute and solo), then
 * every track with its items; markers become REAPER markers and the selection a region named "Selection".
 * @param opts { videoFile: name of the video file in the folder, or null to leave it out; time: Unix seconds }
 * @returns {{ name, rppName, rpp, files: [{ name, kind: 'video'|'guide'|'sound', id? }] }}
 */
export function reaperExport(P, soundOf, opts = {}) {
  const base = fileSafe(P.name), files = [], used = new Set([`${base}.rpp`.toLowerCase()]);
  const claim = want => {
    let n = fileSafe(want), k = 2;
    while (used.has(n.toLowerCase())) n = `${stem(fileSafe(want))} ${k++}.${fileSafe(want).split('.').pop()}`;
    used.add(n.toLowerCase());
    return n;
  };
  const tracks = [];
  const end = projectEnd(P, soundOf);
  if (opts.videoFile) {
    const name = claim(opts.videoFile);
    files.push({ name, kind: 'video' });
    tracks.push({ name: 'Picture', gain: 1, items: [{ pos: 0, len: P.video && P.video.dur ? P.video.dur : end, name: opts.videoFile, file: name, video: true, audioOff: true }] });
  }
  if (P.guide) {
    const name = claim(`${base} guide.wav`);
    files.push({ name, kind: 'guide' });
    tracks.push({ name: 'Guide', gain: D.dbToLin(P.guide.gain || 0), mute: P.guide.mute, solo: P.guide.solo,
      items: [{ pos: 0, len: soundDur(P.guide), name: 'Guide', file: name }] });
  }
  const fileOf = new Map();
  for (const t of P.tracks) {
    const items = [];
    for (const it of t.items) {
      const s = soundOf(it.snd);
      if (!s) continue;
      if (!fileOf.has(it.snd)) { const name = claim(`${s.name}.wav`); fileOf.set(it.snd, name); files.push({ name, kind: 'sound', id: it.snd }); }
      items.push({ pos: it.pos, len: soundDur(s), gain: D.dbToLin(it.gain || 0), name: s.name, file: fileOf.get(it.snd) });
    }
    tracks.push({ name: t.name, gain: D.dbToLin(t.gain || 0), mute: t.mute, solo: t.solo, items });
  }
  const rpp = writeRpp({
    sr: P.guide ? P.guide.sr : 48000, time: opts.time, tracks,
    markers: P.markers.map(m => ({ t: m.t, name: m.name })),
    regions: P.sel && P.sel.b - P.sel.a > 0.001 ? [{ a: P.sel.a, b: P.sel.b, name: 'Selection' }] : [],
  });
  return { name: base, rppName: `${base}.rpp`, rpp, files };
}

/**
 * Read a REAPER project and work out what to load: the video (the first video item), the guide (a track named "Guide",
 * as SFX Workbench writes it), the other tracks and their items, and which files each needs.
 * findFile(path) returns a key for a file that is there (or null).
 * @returns {{ name, sr, video: {file, key, pos}|null, guide: {file, key, gain, mute, solo}|null, tracks: [{ name, gain
 *   (dB), mute, solo, items: [{ key, file, pos, len, soffs, gain (dB), rate, reverse, fadeIn, fadeOut, name, mute }] }],
 *   markers, sel: {a, b}|null (a region named "Selection", as SFX Workbench writes it), missing: string[],
 *   notes: { rate, offset, skipped, muted } }}
 */
export function reaperImport(text, findFile, name = 'REAPER project') {
  const R = readRpp(text), missing = new Set(), notes = { rate: 0, offset: 0, skipped: R.skipped, muted: 0 };
  const has = path => { const k = findFile(path); if (k == null) missing.add(rppBaseName(path)); return k; };
  let video = null, guide = null;
  const tracks = [];
  for (const t of R.tracks) {
    const vid = t.items.find(i => i.video);
    if (vid && !video) {
      const key = has(vid.file);
      if (key != null) { video = { file: vid.file, key, pos: vid.pos }; if (Math.abs(vid.pos) > 0.001) notes.offset++; }
    }
    const audio = t.items.filter(i => !i.video);
    if (!guide && /^guide$/i.test(t.name.trim()) && audio.length === 1) {
      const key = has(audio[0].file);
      if (key != null) { guide = { file: audio[0].file, key, gain: D.linToDb(t.gain || 1e-6), mute: t.mute, solo: t.solo }; continue; }
    }
    if (!audio.length) continue;
    const items = [];
    for (const i of audio) {
      const key = has(i.file);
      if (key == null) continue;
      if (Math.abs(i.rate - 1) > 1e-6) notes.rate++;
      if (i.mute) notes.muted++;
      items.push({ key, file: i.file, pos: i.pos, len: i.len, soffs: i.soffs, gain: i.gain > 0 ? D.linToDb(i.gain) : -96,
        rate: i.rate, reverse: i.reverse, fadeIn: i.fadeIn, fadeOut: i.fadeOut, name: i.name || stem(rppBaseName(i.file)), mute: i.mute });
    }
    tracks.push({ name: t.name || `Track ${tracks.length + 1}`, gain: D.linToDb(t.gain || 1e-6), mute: t.mute, solo: t.solo, items });
  }
  const selR = R.regions.find(r => /^selection$/i.test(r.name.trim()));
  const markers = [...R.markers.map(m => ({ t: m.t, name: m.name })), ...R.regions.filter(r => r !== selR).map(r => ({ t: r.a, name: r.name }))].sort((a, b) => a.t - b.t);
  return { name, sr: R.sr, video, guide, tracks, markers, sel: selR ? { a: selR.a, b: selR.b } : null, missing: [...missing], notes };
}

/**
 * The part of a file an item plays: from its start offset for its length (at playback rate 1), reversed when the item
 * is, with its fades. Returns a new array; the source is not changed.
 */
export function itemAudio(ch, sr, item) {
  const n = D.len(ch), a = D.clamp(Math.round(item.soffs * sr), 0, n), want = item.len > 0 ? Math.round(item.len * sr) : n - a;
  const b = D.clamp(a + want, a, n);
  const out = ch.map(c => c.slice(a, b));
  if (item.reverse) out.forEach(c => c.reverse());
  const m = b - a, fi = Math.min(m, Math.round((item.fadeIn || 0) * sr)), fo = Math.min(m, Math.round((item.fadeOut || 0) * sr));
  for (const c of out) {
    for (let i = 0; i < fi; i++) c[i] *= i / fi;
    for (let i = 0; i < fo; i++) c[m - 1 - i] *= i / fo;
  }
  return out;
}

/** Find a file for a path from an .rpp among picked files: the same relative path, else the same name (any case). */
export function fileFinder(paths) {
  const norm = p => String(p).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const list = paths.map((p, i) => ({ i, p: norm(p), base: norm(p).split('/').pop() }));
  return path => {
    const want = norm(path), base = want.split('/').pop();
    const exact = list.find(x => x.p === want || x.p.endsWith('/' + want));
    if (exact) return exact.i;
    const same = list.find(x => x.base === base);
    return same ? same.i : null;
  };
}
