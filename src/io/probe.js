// SPDX-License-Identifier: Apache-2.0
/**
 * Read a media file's header without decoding it: container, audio codec, native sample rate, channels and whether
 * it holds video. The app uses the sample rate to decode compressed audio at its own rate (the browser's decoder
 * otherwise resamples to the playback device's rate) and the codec to explain files a browser cannot decode.
 *
 * Containers: MP4 / MOV / M4A / M4V (ISO base media), WebM / MKV (Matroska), MP3, Ogg (Opus, Vorbis, FLAC), FLAC,
 * ADTS AAC. WAV and AIFF are decoded by wav.js and are not probed here.
 *
 * @typedef {{ container: string, codec: string|null, sampleRate: number|null, channels: number|null,
 *   hasAudio: boolean, hasVideo: boolean, audioTracks: number, decodable: boolean|null }} Probe
 *   codec: a short name (aac, opus, vorbis, mp3, flac, pcm, alac, ac3, eac3, dts...). decodable: false for codecs
 *   browsers do not decode (AC-3, E-AC-3, DTS, TrueHD), null when unknown.
 */

const NOT_IN_BROWSERS = new Set(['ac3', 'eac3', 'dts', 'truehd', 'mlp']);

function result(container, o) {
  const codec = o.codec || null;
  return {
    container, codec, sampleRate: o.sampleRate || null, channels: o.channels || null,
    hasAudio: !!o.hasAudio, hasVideo: !!o.hasVideo, audioTracks: o.audioTracks || (o.hasAudio ? 1 : 0),
    decodable: codec ? !NOT_IN_BROWSERS.has(codec) : null,
  };
}

const str4 = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));

/* ---------- ISO base media (MP4, MOV, M4A, M4V, 3GP) ---------- */

const MP4_CODECS = {
  mp4a: 'aac', Opus: 'opus', opus: 'opus', 'fLaC': 'flac', alac: 'alac', '.mp3': 'mp3', 'ac-3': 'ac3', 'ec-3': 'eac3',
  dtsc: 'dts', dtsh: 'dts', dtsl: 'dts', mlpa: 'truehd', lpcm: 'pcm', sowt: 'pcm', twos: 'pcm', in24: 'pcm', in32: 'pcm',
  fl32: 'pcm', fl64: 'pcm', raw: 'pcm', 'raw ': 'pcm', ulaw: 'ulaw', alaw: 'alaw', ima4: 'adpcm', samr: 'amr',
};

/** Iterate the boxes in [start, end): yields { type, body, end }. Handles 64-bit and to-end sizes. */
function* boxes(dv, start, end) {
  let p = start;
  while (p + 8 <= end) {
    let size = dv.getUint32(p), head = 8;
    const type = str4(dv, p + 4);
    if (size === 1) {
      if (p + 16 > end) return;
      size = dv.getUint32(p + 8) * 4294967296 + dv.getUint32(p + 12); head = 16;
    } else if (size === 0) size = end - p;
    if (size < head) return;
    yield { type, body: p + head, end: Math.min(end, p + size) };
    p += size;
  }
}
const child = (dv, box, type) => { for (const b of boxes(dv, box.body, box.end)) if (b.type === type) return b; return null; };

function probeIsoBmff(dv) {
  let moov = null, brand = '';
  for (const b of boxes(dv, 0, dv.byteLength)) {
    if (b.type === 'ftyp' && b.end - b.body >= 4) brand = str4(dv, b.body);
    if (b.type === 'moov') { moov = b; break; }
  }
  const container = brand.startsWith('qt') ? 'mov' : 'mp4';
  if (!moov) return result(container, {});
  let hasVideo = false, audio = null, audioTracks = 0;
  for (const trak of boxes(dv, moov.body, moov.end)) {
    if (trak.type !== 'trak') continue;
    const mdia = child(dv, trak, 'mdia'); if (!mdia) continue;
    const hdlr = child(dv, mdia, 'hdlr'), mdhd = child(dv, mdia, 'mdhd');
    const handler = hdlr && hdlr.end - hdlr.body >= 12 ? str4(dv, hdlr.body + 8) : '';
    if (handler === 'vide') { hasVideo = true; continue; }
    if (handler !== 'soun') continue;
    audioTracks++;
    if (audio) continue;
    let timescale = null;
    if (mdhd) timescale = dv.getUint8(mdhd.body) === 1 ? dv.getUint32(mdhd.body + 20) : dv.getUint32(mdhd.body + 12);
    const stsd = (() => { const minf = child(dv, mdia, 'minf'), stbl = minf && child(dv, minf, 'stbl'); return stbl && child(dv, stbl, 'stsd'); })();
    let codec = null, entryRate = null, channels = null;
    if (stsd && stsd.end - stsd.body >= 16) {
      const e = stsd.body + 8, fourcc = str4(dv, e + 4).replace(/\0/g, ' ');
      codec = MP4_CODECS[fourcc] || MP4_CODECS[fourcc.trim()] || fourcc.trim().toLowerCase();
      // AudioSampleEntry: 8 box header + 8 + version(2) ... channelcount at +24, samplerate (16.16) at +32.
      if (e + 36 <= stsd.end) {
        channels = dv.getUint16(e + 24);
        entryRate = dv.getUint32(e + 32) / 65536;
        const version = dv.getUint16(e + 16);
        if (version === 2 && e + 64 <= stsd.end) { entryRate = dv.getFloat64(e + 40); channels = dv.getUint32(e + 48); }
      }
    }
    // Opus always decodes at 48 kHz; otherwise the media timescale of an audio track is its sample rate.
    const sampleRate = codec === 'opus' ? 48000 : (entryRate >= 4000 && entryRate <= 768000 ? Math.round(entryRate) : timescale);
    audio = { codec, sampleRate, channels };
  }
  return result(container, { ...(audio || {}), hasAudio: !!audio, hasVideo, audioTracks });
}

/* ---------- Matroska / WebM ---------- */

function vint(dv, p, keepMarker) {
  const first = dv.getUint8(p);
  let len = 1, mask = 0x80;
  while (len <= 8 && !(first & mask)) { len++; mask >>= 1; }
  if (len > 8) return null;
  let v = keepMarker ? first : first & (mask - 1), allOnes = (first & (mask - 1)) === mask - 1;
  for (let i = 1; i < len; i++) { const b = dv.getUint8(p + i); v = v * 256 + b; if (b !== 255) allOnes = false; }
  return { v, len, unknown: !keepMarker && allOnes };
}

/** Iterate EBML elements in [start, end): yields { id, body, end }. Unknown sizes run to the parent's end. */
function* elements(dv, start, end) {
  let p = start;
  while (p < end - 1) {
    const id = vint(dv, p, true); if (!id) return;
    const sz = vint(dv, p + id.len, false); if (!sz) return;
    const body = p + id.len + sz.len, stop = sz.unknown ? end : Math.min(end, body + sz.v);
    yield { id: id.v, body, end: stop };
    if (sz.unknown) return;
    p = stop;
  }
}
const ebmlUint = (dv, e) => { let v = 0; for (let i = e.body; i < e.end; i++) v = v * 256 + dv.getUint8(i); return v; };
const ebmlFloat = (dv, e) => (e.end - e.body === 4 ? dv.getFloat32(e.body) : e.end - e.body === 8 ? dv.getFloat64(e.body) : 0);
const ebmlString = (dv, e) => { let s = ''; for (let i = e.body; i < e.end; i++) { const c = dv.getUint8(i); if (!c) break; s += String.fromCharCode(c); } return s; };

const MKV_CODECS = [[/^A_OPUS/, 'opus'], [/^A_VORBIS/, 'vorbis'], [/^A_AAC/, 'aac'], [/^A_MPEG\/L3/, 'mp3'], [/^A_MPEG/, 'mp2'],
  [/^A_FLAC/, 'flac'], [/^A_PCM/, 'pcm'], [/^A_EAC3/, 'eac3'], [/^A_AC3/, 'ac3'], [/^A_DTS/, 'dts'], [/^A_TRUEHD/, 'truehd'], [/^A_ALAC/, 'alac']];

function probeMatroska(dv) {
  let docType = 'mkv', tracks = null;
  for (const top of elements(dv, 0, dv.byteLength)) {
    if (top.id === 0x1A45DFA3) { for (const e of elements(dv, top.body, top.end)) if (e.id === 0x4282) docType = ebmlString(dv, e) === 'webm' ? 'webm' : 'mkv'; }
    if (top.id === 0x18538067) {
      for (const e of elements(dv, top.body, top.end)) {
        if (e.id === 0x1654AE6B) { tracks = e; break; }
        if (e.id === 0x1F43B675) break; // first Cluster: tracks always come before media data
      }
      break;
    }
  }
  if (!tracks) return result(docType, {});
  let hasVideo = false, audio = null, audioTracks = 0;
  for (const t of elements(dv, tracks.body, tracks.end)) {
    if (t.id !== 0xAE) continue;
    let type = 0, codecId = '', rate = null, channels = null;
    for (const e of elements(dv, t.body, t.end)) {
      if (e.id === 0x83) type = ebmlUint(dv, e);
      else if (e.id === 0x86) codecId = ebmlString(dv, e);
      else if (e.id === 0xE1) {
        for (const a of elements(dv, e.body, e.end)) {
          if (a.id === 0xB5 && !rate) rate = ebmlFloat(dv, a);
          else if (a.id === 0x78B5) rate = ebmlFloat(dv, a); // output sampling frequency (SBR AAC)
          else if (a.id === 0x9F) channels = ebmlUint(dv, a);
        }
      }
    }
    if (type === 1) hasVideo = true;
    if (type !== 2) continue;
    audioTracks++;
    if (audio) continue;
    const codec = (MKV_CODECS.find(([re]) => re.test(codecId)) || [null, codecId.toLowerCase() || null])[1];
    audio = { codec, sampleRate: codec === 'opus' ? 48000 : rate ? Math.round(rate) : null, channels };
  }
  return result(docType, { ...(audio || {}), hasAudio: !!audio, hasVideo, audioTracks });
}

/* ---------- MP3, ADTS AAC, FLAC, Ogg ---------- */

const MP3_RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] }; // by MPEG version bits
function probeMp3(dv) {
  let p = 0;
  if (dv.byteLength >= 10 && str4(dv, 0).startsWith('ID3')) {
    p = 10 + ((dv.getUint8(6) & 127) << 21 | (dv.getUint8(7) & 127) << 14 | (dv.getUint8(8) & 127) << 7 | (dv.getUint8(9) & 127));
  }
  for (const end = Math.min(dv.byteLength - 4, p + 65536); p < end; p++) {
    if (dv.getUint8(p) !== 0xFF || (dv.getUint8(p + 1) & 0xE0) !== 0xE0) continue;
    const b1 = dv.getUint8(p + 1), b2 = dv.getUint8(p + 2), b3 = dv.getUint8(p + 3);
    const ver = (b1 >> 3) & 3, layer = (b1 >> 1) & 3, ri = (b2 >> 2) & 3;
    if (ver === 1 || layer === 0 || ri === 3 || (b2 >> 4) === 15) continue;
    return result('mp3', { codec: layer === 1 ? 'mp3' : 'mp2', sampleRate: MP3_RATES[ver][ri], channels: (b3 >> 6) === 3 ? 1 : 2, hasAudio: true });
  }
  return null;
}
const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
function probeAdts(dv) {
  const b2 = dv.getUint8(2), b3 = dv.getUint8(3), ri = (b2 >> 2) & 15;
  return result('aac', { codec: 'aac', sampleRate: AAC_RATES[ri] || null, channels: ((b2 & 1) << 2) | (b3 >> 6) || null, hasAudio: true });
}
function flacStreamInfo(dv, p) { // p: start of the STREAMINFO body
  const rate = (dv.getUint8(p + 10) << 12) | (dv.getUint8(p + 11) << 4) | (dv.getUint8(p + 12) >> 4);
  return { sampleRate: rate, channels: ((dv.getUint8(p + 12) >> 1) & 7) + 1 };
}
function probeOgg(dv) {
  // First page: header 27 bytes + segment table; its first packet identifies the codec.
  const segs = dv.getUint8(26), p = 27 + segs;
  if (p + 20 > dv.byteLength) return result('ogg', {});
  const sig8 = String.fromCharCode(...new Uint8Array(dv.buffer, dv.byteOffset + p, 8));
  if (sig8 === 'OpusHead') return result('ogg', { codec: 'opus', sampleRate: 48000, channels: dv.getUint8(p + 9), hasAudio: true });
  if (sig8.slice(1, 7) === 'vorbis') return result('ogg', { codec: 'vorbis', sampleRate: dv.getUint32(p + 12, true), channels: dv.getUint8(p + 11), hasAudio: true });
  if (sig8.slice(1, 5) === 'FLAC') return result('ogg', { codec: 'flac', ...flacStreamInfo(dv, p + 17), hasAudio: true });
  return result('ogg', {});
}

/**
 * Probe a media file.
 * @param {ArrayBuffer} buf
 * @returns {Probe|null} null when the format is not recognised.
 */
export function probeMedia(buf) {
  const dv = new DataView(buf);
  if (dv.byteLength < 12) return null;
  const s4 = str4(dv, 0);
  try {
    if (str4(dv, 4) === 'ftyp' || ['moov', 'mdat', 'wide', 'free', 'skip'].includes(str4(dv, 4))) return probeIsoBmff(dv);
    if (dv.getUint32(0) === 0x1A45DFA3) return probeMatroska(dv);
    if (s4 === 'fLaC') return result('flac', { codec: 'flac', ...flacStreamInfo(dv, 8), hasAudio: true });
    if (s4 === 'OggS') return probeOgg(dv);
    if (dv.getUint8(0) === 0xFF && (dv.getUint8(1) & 0xF6) === 0xF0) return probeAdts(dv);
    if (s4.startsWith('ID3') || (dv.getUint8(0) === 0xFF && (dv.getUint8(1) & 0xE0) === 0xE0)) return probeMp3(dv);
  } catch (e) {
    return null; // truncated or malformed header: let the browser try
  }
  return null;
}

/** Plain names for codecs, for messages. */
export const CODEC_NAMES = {
  aac: 'AAC', opus: 'Opus', vorbis: 'Vorbis', mp3: 'MP3', mp2: 'MP2', flac: 'FLAC', pcm: 'PCM', alac: 'Apple Lossless',
  ac3: 'AC-3 (Dolby Digital)', eac3: 'E-AC-3 (Dolby Digital Plus)', dts: 'DTS', truehd: 'Dolby TrueHD', amr: 'AMR',
  ulaw: 'µ-law', alaw: 'A-law', adpcm: 'ADPCM',
};
