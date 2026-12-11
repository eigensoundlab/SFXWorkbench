// SPDX-License-Identifier: Apache-2.0
/** Import (WAV parser, or the browser's decoder for compressed formats) and saving (direct download, or the Claude artifact downloads capability when embedded there). */
import * as D from '../dsp/index.js';
import { h, toast } from './dom.js';
import { S, cur, newSound } from './state.js';
import { khz, bitsLabel, safeName } from './format.js';
import { ctx } from './audio.js';
import { select, renderLibrary } from './library.js';
import { openVideoImport } from './videoimport.js';

let dlPromise = null;
export const inViewer = () => !!(window.claude && typeof window.claude.use === 'function');
export function downloadsCap() {
  if (!dlPromise) dlPromise = inViewer() ? Promise.resolve(window.claude.use('downloads')).catch(() => null) : Promise.resolve(null);
  return dlPromise;
}
export function encodeFor(snd, meta) {
  let ch = snd.ch, sr = snd.sr;
  const tsr = S.exp.sr === 'source' ? meta.sr : +S.exp.sr;
  let bits = meta.bits, isFloat = meta.isFloat;
  if (S.exp.fmt === '16') { bits = 16; isFloat = false; } else if (S.exp.fmt === '24') { bits = 24; isFloat = false; } else if (S.exp.fmt === '32f') { bits = 32; isFloat = true; }
  if (tsr !== sr) { ch = D.resample(ch, sr, tsr); sr = tsr; }
  if (S.fin.ceil) { const pk = D.peak(ch), lim = D.dbToLin(-0.3); if (pk > lim) ch = D.scale(ch, lim / pk); }
  return D.encodeWav(ch, sr, bits, isFloat, D.carryMeta(chunksFor(snd, meta), { sr, channels: ch.length, bits, isFloat }));
}
/** The metadata a save carries: the sound's own, else its source's; variations, takes and loops (not library sounds) come from the selected sound. */
function chunksFor(snd, meta) {
  if (snd.chunks) return snd.chunks;
  if (meta && meta.chunks) return meta.chunks;
  const s = !snd.origin ? cur() : null;
  return s && s.chunks ? s.chunks : null;
}
export async function saveBytes(filename, bytes, mime) {
  if (inViewer()) {
    const dl = await downloadsCap();
    if (!dl) { toast('Saving files is not available in this view. Use the offline copy of SFX Workbench to save WAVs.', 'err'); return false; }
    let name = filename, data = bytes;
    if (!/\.zip$/i.test(name)) { data = D.zip([{ name, data: bytes }]); name = name.replace(/\.wav$/i, '') + '.zip'; }
    try { await dl.save({ filename: name, data: new Blob([data]) }); toast('Saved ' + name); return true; }
    catch (e) {
      const code = e && e.code;
      if (code === 'declined') toast('Save cancelled');
      else if (code === 'rate_limited') toast('A save prompt is already open.');
      else if (code === 'too_large') toast('That file is too large to save from this view.', 'err');
      else toast('Could not save: ' + ((e && e.message) || code || 'unknown error'), 'err');
      return false;
    }
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = h('a', { href: url, download: filename }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('Saved ' + filename);
  return true;
}
/**
 * Where saves go instead of downloads (the Kurator link, see kurator.js): { send(files) } where files are
 * [{ name, bytes, meta }]. null: downloads.
 */
let saveTarget = null;
export const setSaveTarget = t => { saveTarget = t; };
export function saveSound(snd, meta, base) {
  let bytes;
  try { bytes = encodeFor(snd, meta); } catch (e) { console.error(e); toast('Could not encode the WAV: ' + e.message, 'err'); return; }
  if (saveTarget) return saveTarget.send([{ name: safeName(base) + '.wav', bytes, meta }]);
  return saveBytes(safeName(base) + '.wav', bytes, 'audio/wav');
}
export async function saveZip(name, items) {
  try {
    const files = items.map(it => ({ name: safeName(it.name) + '.wav', bytes: encodeFor(it, it.meta || it), meta: it.meta || it }));
    if (saveTarget) { await saveTarget.send(files); return; }   // each sound as its own file
    await saveBytes(safeName(name) + '.zip', D.zip(files.map(f => ({ name: f.name, data: f.bytes }))), 'application/zip');
  }
  catch (e) { console.error(e); toast('Could not build the zip: ' + e.message, 'err'); }
}
/** Video and audio file names the importers accept (the file picker, drag and drop, and the Folders view). */
export const MEDIA_EXT = /\.(wav|wave|aif|aiff|aifc|mp3|ogg|oga|opus|flac|m4a|aac|webm|mp4|m4v|mov|mkv|3gp)$/i;
const MAX_BYTES = 2 * 1024 ** 3;

/** Decode with the browser at `rate` (the file's own rate, so nothing is resampled); falls back to the playback rate. */
async function decodeAt(buf, rate) {
  if (rate && typeof OfflineAudioContext !== 'undefined') {
    let oc = null;
    try { oc = new OfflineAudioContext(1, 1, rate); } catch (e) { oc = null; } // rate outside what this browser allows
    if (oc) return oc.decodeAudioData(buf.slice(0));
  }
  return ctx().decodeAudioData(buf.slice(0));
}

/**
 * Decode a File or Blob: our own WAV/AIFF parser first (keeps bit depth, no resampling), then the browser's decoder
 * for compressed audio and for the sound of videos (MP3, OGG, FLAC, M4A, MP4, MOV, WebM, MKV...), at the file's own
 * sample rate read by probeMedia(). Compressed sources are marked `decoded` and save as 24-bit by default; the sound of
 * a video is also marked `fromVideo`, with its codec and number of audio tracks.
 */
export async function decodeFile(f) {
  if (f.size > MAX_BYTES) throw new Error(`This file is ${(f.size / 1024 ** 3).toFixed(1)} GB. Browsers can only read files under 2 GB in one piece; export the part you need first.`);
  const buf = await f.arrayBuffer();
  const dec = D.decodeAudioFile(buf);
  if (dec) return dec;
  const probe = D.probeMedia(buf);
  const codecName = probe && probe.codec ? (D.CODEC_NAMES[probe.codec] || probe.codec) : '';
  if (probe && probe.hasVideo && !probe.hasAudio) throw new Error('This video has no sound track.');
  if (probe && probe.decodable === false) {
    throw new Error(`Its sound is ${codecName}, which browsers cannot decode. Export the sound as WAV from your video editor, or save the video again with AAC audio.`);
  }
  let ab;
  try { ab = await decodeAt(buf, probe && probe.sampleRate); }
  catch (e) {
    const what = probe && probe.hasVideo ? `the sound of this video${codecName ? ` (${codecName})` : ''}` : `this file${codecName ? ` (${codecName})` : ''}`;
    throw new Error(`This browser cannot decode ${what}. Try Chrome or Edge, or export the sound as WAV first.`);
  }
  return {
    sr: ab.sampleRate, ch: Array.from({ length: ab.numberOfChannels }, (_, i) => ab.getChannelData(i).slice()), bits: 24, isFloat: false,
    decoded: true, codec: codecName, fromVideo: !!(probe && probe.hasVideo), audioTracks: probe ? probe.audioTracks : 1,
  };
}

/** The toast for a decoded (compressed) file or the sound of a video. */
export function decodedText(name, dec) {
  const tracks = dec.audioTracks > 1 ? ` It has ${dec.audioTracks} sound tracks; the browser decodes one of them.` : '';
  return `Loaded ${dec.fromVideo ? 'the sound of ' : ''}${name} · ${khz(dec.sr)} kHz${dec.codec ? ' · ' + dec.codec : ''}, decoded at its own rate; saves default to 24-bit.${tracks}`;
}

/** "keeps its date, project and 3 keywords": what the file's metadata says, for the toast and the library. */
export function keptText(chunks) {
  if (!chunks || !chunks.length) return '';
  const m = D.metaSummary(chunks), parts = [];
  if (m.date) parts.push('date');
  if (m.project) parts.push('project');
  if (m.keywords.length) parts.push(m.keywords.length + (m.keywords.length === 1 ? ' keyword' : ' keywords'));
  return parts.length ? 'keeps its ' + parts.join(', ').replace(/, ([^,]*)$/, ' and $1') : 'keeps its metadata';
}
/**
 * Add files to the library and select the last one. Returns the new sounds, null where a file failed.
 * Videos open the video import dialog, where takes or a range can be picked (opts.wholeVideo skips it).
 */
export async function importFiles(files, opts = {}) {
  let last = null;
  const made = [];
  for (const f of files) {
    made.push(null);
    try {
      const dec = await decodeFile(f);
      if (!D.len(dec.ch)) throw new Error('No audio in this file.');
      if (dec.fromVideo && !opts.wholeVideo) {
        const got = await openVideoImport(f, dec);
        if (got.length) { made[made.length - 1] = got[0]; made.push(...got.slice(1)); last = got[got.length - 1]; }
        continue;
      }
      last = newSound(f.name.replace(/\.[^.]+$/, ''), dec.sr, dec.ch, dec.bits, dec.isFloat, 'file');
      if (dec.chunks && dec.chunks.length) last.chunks = dec.chunks;
      S.sounds.push(last);
      made[made.length - 1] = last;
      const kept = keptText(dec.chunks);
      toast(dec.decoded ? decodedText(f.name, dec) : `Loaded ${f.name} · ${khz(dec.sr)} kHz · ${bitsLabel(dec)}${kept ? ' · ' + kept : ''}`);
    } catch (e) {
      console.error(e); toast(`${f.name}: ${e.message || 'could not be read as audio'}`, 'err');
    }
  }
  if (last) select(last.id); else renderLibrary();
  return made;
}
